// Daily Spin: every approved player can turn the wheel once a day (US Eastern) and wins points.
//
// The server draws the prize; the wheel on the screen only shows it. A supervisor sets how many
// points may be given away a day, for all players together. A prize that would go over that total
// is left out of the draw, and once not even the smallest one fits, the spin is over for the day.
//
// daily_spins holds one row per player and day (a unique key), and spins of one room go one after
// the other (the settings row is locked), so nobody spins twice and the total is never passed.
// The points count toward a player's balance through getPointsSummary.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { forgetBoard } = require('./leaderboard');
const { loadConfig } = require('./gameCredit');
const { allowed, bonusStatus, refusal } = require('./bonusRules');
const { addDays, easternDateString, easternIso } = require('./easternTime');

const SLICES = 8;
const HISTORY_DAYS = 14;
// `chance` is in percent. On the wheel in this order, so big and small ones alternate.
const DEFAULTS = {
  dailyPoints: 1000,
  prizes: [
    { points: 5, chance: 28 }, { points: 50, chance: 4 }, { points: 10, chance: 24 }, { points: 25, chance: 8 },
    { points: 15, chance: 16 }, { points: 100, chance: 2 }, { points: 20, chance: 12 }, { points: 30, chance: 6 },
  ],
};

const whole = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

// ---------- Rules (pure) ----------

// The settings from the form, or what is wrong with them.
function readSettings(body) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether the Daily Spin is on or off.' };
  if (!whole(body.dailyPoints, 1, 10000000)) return { error: 'The points a day must be a whole number from 1 to 10,000,000.' };
  if (!Array.isArray(body.prizes) || body.prizes.length !== SLICES) return { error: `The wheel needs ${SLICES} prizes.` };
  const prizes = body.prizes.map((prize) => ({ points: prize?.points, chance: prize?.chance }));
  if (prizes.some((prize) => !whole(prize.points, 1, 1000000))) return { error: 'Every prize must be a whole number of points from 1 to 1,000,000.' };
  if (prizes.some((prize) => !whole(prize.chance, 1, 100))) return { error: 'Every chance must be a whole number, at least 1%.' };
  if (prizes.reduce((sum, prize) => sum + prize.chance, 0) !== 100) return { error: 'The chances must add up to 100%.' };
  if (prizes.some((prize) => prize.points > body.dailyPoints)) return { error: 'No prize can be bigger than the points a day.' };
  return { enabled: body.enabled, rules: { dailyPoints: body.dailyPoints, prizes } };
}

const smallestPrize = (rules) => Math.min(...rules.prizes.map((prize) => prize.points));

// The slice that wins, or null when nothing fits in what is left today.
function draw(rules, left, random = crypto.randomInt) {
  const inDraw = rules.prizes.map((prize, slice) => ({ ...prize, slice })).filter((prize) => prize.points <= left);
  if (!inDraw.length) return null;
  let ticket = random(inDraw.reduce((sum, prize) => sum + prize.chance, 0));
  for (const prize of inDraw) {
    if (ticket < prize.chance) return prize.slice;
    ticket -= prize.chance;
  }
  return inDraw.at(-1).slice;
}

// ---------- Reading ----------

async function getSettings(conn, gameRoomId, lock = false) {
  const [[row]] = await conn.query(`SELECT enabled, rules, updated_by FROM daily_spin_settings WHERE game_room_id = ?${lock ? ' FOR UPDATE' : ''}`, [gameRoomId]);
  return { enabled: Boolean(Number(row?.enabled)), rules: { ...DEFAULTS, ...(row ? parseJson(row.rules) : {}) }, updatedBy: row?.updated_by || '' };
}

async function givenOn(conn, gameRoomId, day) {
  const [[row]] = await conn.query('SELECT COALESCE(SUM(drawn_points), 0) AS points FROM daily_spins WHERE game_room_id = ? AND spin_day = ?', [gameRoomId, day]);
  return Number(row.points);
}

async function mySpin(conn, gameRoomId, phone, day) {
  const [[row]] = await conn.query('SELECT points FROM daily_spins WHERE game_room_id = ? AND phone = ? AND spin_day = ?', [gameRoomId, phone, day]);
  return row ? { points: Number(row.points) } : null;
}

const isApproved = async (conn, gameRoomId, phone) => {
  const [[row]] = await conn.query("SELECT 1 AS approved FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved'", [phone, gameRoomId]);
  return Boolean(row);
};

const nextSpinAt = (day) => easternIso(`${addDays(day, 1)} 00:00:00`);

// ---------- Pages ----------

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });

// The wheel for the player: null while it is off or the player is not approved.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const day = easternDateString();
    const settings = await getSettings(db, gameRoomId);
    if (!settings.enabled || !(await isApproved(db, gameRoomId, req.customerPhone))) return res.json({ success: true, spin: null });
    const [mine, given, { pointsPerDollar }, bonus] = await Promise.all([
      mySpin(db, gameRoomId, req.customerPhone, day), givenOn(db, gameRoomId, day), loadConfig(db, gameRoomId), bonusStatus(db, req.customerPhone, gameRoomId),
    ]);
    // Nothing they could win: no wheel. The notice on their home page says why.
    if (!mine && allowed(bonus, smallestPrize(settings.rules)) < smallestPrize(settings.rules)) return res.json({ success: true, spin: null });
    return res.json({
      success: true,
      spin: {
        day, prizes: settings.rules.prizes, mine, pointsPerDollar, nextAt: nextSpinAt(day),
        soldOut: !mine && settings.rules.dailyPoints - given < smallestPrize(settings.rules),
      },
    });
  } catch (error) {
    return serverError(res, 'load daily spin', error);
  }
});

router.post('/', requireCustomerAuth, async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const settings = await getSettings(conn, gameRoomId, true);
    const stop = async (...problem) => { await conn.rollback(); return refuse(res, ...problem); };
    if (!settings.enabled) return await stop(409, 'SPIN_OFF', 'The Daily Spin is not on right now.');
    if (!(await isApproved(conn, gameRoomId, phone))) return await stop(403, 'NOT_APPROVED', 'You can spin once your account is approved.');
    // Read after the lock, so a spin that waited over midnight belongs to the new day.
    const day = easternDateString();
    const before = await mySpin(conn, gameRoomId, phone, day);
    if (before) return await stop(409, 'ALREADY_SPUN', `You already spun today and won ${before.points.toLocaleString('en-US')} points. Come back tomorrow!`);
    const bonus = await bonusStatus(conn, phone, gameRoomId);
    if (allowed(bonus, smallestPrize(settings.rules)) < smallestPrize(settings.rules)) {
      const { code, message } = refusal(bonus) || refusal({ ...bonus, leftPoints: 0 });
      return await stop(403, code, message);
    }
    const slice = draw(settings.rules, allowed(bonus, settings.rules.dailyPoints - await givenOn(conn, gameRoomId, day)));
    if (slice === null) return await stop(409, 'SOLD_OUT', "Today's points are all gone. Come back tomorrow!");
    const { points } = settings.rules.prizes[slice];
    await conn.query('INSERT INTO daily_spins (game_room_id, phone, spin_day, points, drawn_points) VALUES (?, ?, ?, ?, ?)', [gameRoomId, phone, day, points, points]);
    await conn.commit();
    forgetBoard(gameRoomId);
    // With the prizes it was drawn from: a supervisor may have changed them since the page loaded.
    return res.json({ success: true, slice, points, prizes: settings.rules.prizes });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'daily spin', error);
  } finally {
    conn.release();
  }
});

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const today = easternDateString();
    const [settings, { pointsPerDollar }, [days], [spins]] = await Promise.all([
      getSettings(db, gameRoomId),
      loadConfig(db, gameRoomId),
      db.query(
        `SELECT DATE_FORMAT(spin_day, '%Y-%m-%d') AS day, COUNT(*) AS players, SUM(drawn_points) AS points FROM daily_spins
         WHERE game_room_id = ? AND spin_day >= ? GROUP BY spin_day ORDER BY spin_day DESC`,
        [gameRoomId, addDays(today, 1 - HISTORY_DAYS)],
      ),
      db.query(
        `SELECT s.id, s.phone, s.points, a.name FROM daily_spins s LEFT JOIN applications a ON a.phone = s.phone AND a.game_room_id = s.game_room_id
         WHERE s.game_room_id = ? AND s.spin_day = ? ORDER BY s.id DESC LIMIT 200`,
        [gameRoomId, today],
      ),
    ]);
    return res.json({
      success: true, ...settings, pointsPerDollar, today,
      days: days.map((row) => ({ day: row.day, players: Number(row.players), points: Number(row.points) })),
      spins: spins.map((row) => ({ id: Number(row.id), name: row.name || 'Player', phone: row.phone, points: Number(row.points) })),
    });
  } catch (error) {
    return serverError(res, 'load daily spin settings', error);
  }
});

router.put('/settings', requireSupervisorAuth, requireMaster, express.json({ limit: '4kb' }), async (req, res) => {
  const { enabled, rules, error: problem } = readSettings(req.body);
  if (problem) return refuse(res, 400, 'VALIDATION_ERROR', problem);
  const gameRoomId = requestRoomId(req);
  const actor = String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await getSettings(conn, gameRoomId, true);
    await conn.query(
      `INSERT INTO daily_spin_settings (game_room_id, enabled, rules, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), rules = VALUES(rules), updated_by = VALUES(updated_by)`,
      [gameRoomId, enabled ? 1 : 0, JSON.stringify(rules), actor],
    );
    await writeAuditLog(req.user, before.enabled === enabled ? 'daily_spin_updated' : enabled ? 'daily_spin_started' : 'daily_spin_stopped', 'settings', 'daily_spin', {
      before: { enabled: before.enabled, ...before.rules }, after: { enabled, ...rules },
    }, conn);
    await conn.commit();
    return res.json({ success: true, enabled, rules, updatedBy: actor });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save daily spin', error);
  } finally {
    conn.release();
  }
});

module.exports = { router, DEFAULTS, readSettings, draw };

// The free points games on the Games page (Knockout Kang, Gorilla Smash): one point in a game is one
// Play4Perks point, up to a weekly limit per tier for all these games together (Damian, 2026-12-30).
// A week is Monday to Sunday, US Eastern.
//
// The games run in the player's browser, so what they report is never trusted as it is:
//   - a run is started here, belongs to one player and one game, and starting another one ends it;
//   - points count only as fast as the game can really give them, measured with the server's clock;
//   - a run gives at most the game's own maximum, a week at most the tier's limit;
//   - the rules for everything free (bonusRules.js) come first: the $25 unlock and Bronze's $25 in 30 days.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { loadConfig } = require('./gameCredit');
const { bonusStatus, dayText, refusal } = require('./bonusRules');
const { addDays, easternDateString } = require('./easternTime');

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const DEFAULT_LIMITS = { Bronze: 500, Silver: 1000, Gold: 1500, Diamond: 2500 };
const MAX_LIMIT = 1000000;
const RUN_HOURS = 2;

// `steps`: the points a run can stand at, and the fewest seconds it takes to get there.
const GAMES = {
  // Five clean hits are a point; punches come at most five a second.
  'knockout-kang': { name: 'Knockout Kang', steps: Array.from({ length: 20 }, (_, index) => [index + 1, index + 1]) },
  // A cleared wave gives 5, 5, 10, 10 and 20. Its enemies arrive over 20, 27, 35, 45 and 64 seconds; four fifths of that is asked.
  'gorilla-smash': { name: 'Gorilla Smash', steps: [[5, 16], [10, 40], [20, 71], [30, 110], [50, 164]] },
};

// ---------- Rules (pure) ----------

// What a run may stand at: the highest step reached by both the points and the clock.
const believable = (game, points, seconds) => GAMES[game].steps.reduce((best, [worth, least]) => (worth <= points && least <= seconds ? worth : best), 0);

// The Monday of the week a day (YYYY-MM-DD) is in.
function weekStart(day) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function readSettings(body) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether the games give points or not.' };
  const limits = Object.fromEntries(TIERS.map((tier) => [tier, body.limits?.[tier]]));
  if (TIERS.some((tier) => !Number.isSafeInteger(limits[tier]) || limits[tier] < 0 || limits[tier] > MAX_LIMIT)) {
    return { error: `Every weekly limit must be a whole number from 0 to ${MAX_LIMIT.toLocaleString('en-US')}.` };
  }
  return { enabled: body.enabled, limits };
}

// Where a player stands this week. `left` is what can still be won now; `message` says why nothing can.
function standing({ limits, bonus, won, week }) {
  const tier = TIERS.includes(bonus.tier) ? bonus.tier : 'Bronze';
  const limit = limits[tier];
  const weekLeft = Math.max(0, limit - won);
  const left = bonus.leftPoints === null ? weekLeft : Math.min(weekLeft, bonus.leftPoints);
  const nextWeek = addDays(week, 7);
  const refused = refusal(bonus);
  const reason = refused?.code === 'BONUS_LOCKED' ? 'locked' : weekLeft === 0 ? 'week' : refused ? 'bonus' : null;
  const message = reason === 'week' ? `You won all your ${limit.toLocaleString('en-US')} points of this week. New points start on ${dayText(nextWeek)}.` : reason ? refused.message : null;
  return { tier, limit, won, left, reason, message, nextWeek };
}

// ---------- Reading ----------

async function getSettings(conn, gameRoomId, lock = false) {
  const [[row]] = await conn.query(`SELECT enabled, limits, updated_by FROM mini_game_settings WHERE game_room_id = ?${lock ? ' FOR UPDATE' : ''}`, [gameRoomId]);
  const stored = typeof row?.limits === 'string' ? JSON.parse(row.limits) : row?.limits;
  return { enabled: Boolean(Number(row?.enabled)), limits: { ...DEFAULT_LIMITS, ...stored }, updatedBy: row?.updated_by || '' };
}

const isApproved = async (conn, gameRoomId, phone, lock = false) => {
  const [[row]] = await conn.query(`SELECT status FROM applications WHERE phone = ? AND game_room_id = ?${lock ? ' FOR UPDATE' : ''}`, [phone, gameRoomId]);
  return row?.status === 'approved';
};

async function readStanding(conn, gameRoomId, phone, limits, week) {
  const bonus = await bonusStatus(conn, phone, gameRoomId);
  const [[row]] = await conn.query('SELECT COALESCE(SUM(earned_points), 0) AS won FROM mini_game_runs WHERE game_room_id = ? AND phone = ? AND week_start = ?', [gameRoomId, phone, week]);
  return standing({ limits, bonus, won: Number(row.won), week });
}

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

// `week` is null while the games are only for practice in this room.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await getSettings(db, gameRoomId);
    if (!settings.enabled || !(await isApproved(db, gameRoomId, req.customerPhone))) return res.json({ success: true, week: null });
    return res.json({ success: true, week: await readStanding(db, gameRoomId, req.customerPhone, settings.limits, weekStart(easternDateString())) });
  } catch (error) {
    return serverError(res, 'load free games', error);
  }
});

// A run begins. `run` is null when nothing can be won now: the game is then for practice.
router.post('/runs', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const game = String(req.body?.game || '');
  if (!Object.hasOwn(GAMES, game)) return refuse(res, 400, 'VALIDATION_ERROR', 'Unknown game.');
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // The player's own row is locked, so two phones of one player go one after the other.
    const approved = await isApproved(conn, gameRoomId, phone, true);
    const settings = await getSettings(conn, gameRoomId);
    let [run, week] = [null, null];
    if (approved && settings.enabled) {
      const monday = weekStart(easternDateString());
      week = await readStanding(conn, gameRoomId, phone, settings.limits, monday);
      await conn.query('UPDATE mini_game_runs SET ended = 1 WHERE game_room_id = ? AND phone = ? AND ended = 0', [gameRoomId, phone]);
      if (week.left > 0) {
        run = crypto.randomUUID();
        await conn.query('INSERT INTO mini_game_runs (run_id, game_room_id, phone, game, week_start) VALUES (?, ?, ?, ?, ?)', [run, gameRoomId, phone, game, monday]);
      }
    }
    await conn.commit();
    return res.json({ success: true, run, week });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'start free game', error);
  } finally {
    conn.release();
  }
});

// Where the run stands now. The same points sent twice count once.
router.put('/runs/:id', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const { points, ended } = req.body || {};
  if (!Number.isSafeInteger(points) || points < 0 || points > 1000 || typeof ended !== 'boolean') return refuse(res, 400, 'VALIDATION_ERROR', 'Those points are not right.');
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const stop = async (...problem) => { await conn.rollback(); return refuse(res, ...problem); };
    if (!(await isApproved(conn, gameRoomId, phone, true))) return await stop(403, 'NOT_APPROVED', 'You can win points once your account is approved.');
    const settings = await getSettings(conn, gameRoomId);
    if (!settings.enabled) return await stop(409, 'GAMES_OFF', 'The games do not give points right now.');
    const [[run]] = await conn.query(
      `SELECT id, game, seen_points, earned_points, ended, DATE_FORMAT(week_start, '%Y-%m-%d') AS week, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS seconds
       FROM mini_game_runs WHERE run_id = ? AND game_room_id = ? AND phone = ?`,
      [String(req.params.id).slice(0, 36), gameRoomId, phone],
    );
    if (!run) return await stop(404, 'NOT_FOUND', 'This game was not found.');
    if (Number(run.ended) || Number(run.seconds) > RUN_HOURS * 3600 || !Object.hasOwn(GAMES, run.game)) return await stop(409, 'RUN_OVER', 'This game is over. Start a new one.');
    const before = await readStanding(conn, gameRoomId, phone, settings.limits, run.week);
    const seen = Math.max(Number(run.seen_points), believable(run.game, points, Number(run.seconds)));
    const added = Math.min(seen - Number(run.seen_points), before.left);
    await conn.query('UPDATE mini_game_runs SET seen_points = ?, points = points + ?, earned_points = earned_points + ?, ended = ? WHERE id = ?', [seen, added, added, ended ? 1 : 0, run.id]);
    const week = added ? await readStanding(conn, gameRoomId, phone, settings.limits, run.week) : before;
    await conn.commit();
    return res.json({ success: true, added, runPoints: Number(run.earned_points) + added, week });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save free game points', error);
  } finally {
    conn.release();
  }
});

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const week = weekStart(easternDateString());
    const [settings, { pointsPerDollar }, [players]] = await Promise.all([
      getSettings(db, gameRoomId), loadConfig(db, gameRoomId),
      db.query(
        `SELECT r.phone, MAX(a.name) AS name, SUM(r.earned_points) AS points FROM mini_game_runs r
         LEFT JOIN applications a ON a.phone = r.phone AND a.game_room_id = r.game_room_id
         WHERE r.game_room_id = ? AND r.week_start = ? GROUP BY r.phone HAVING points > 0 ORDER BY points DESC, r.phone`,
        [gameRoomId, week],
      ),
    ]);
    return res.json({
      success: true, ...settings, pointsPerDollar,
      week: {
        from: week, to: addDays(week, 6), players: players.length, points: players.reduce((sum, row) => sum + Number(row.points), 0),
        top: players.slice(0, 5).map((row) => ({ phone: row.phone, name: row.name || 'Player', points: Number(row.points) })),
      },
    });
  } catch (error) {
    return serverError(res, 'load free games settings', error);
  }
});

router.put('/settings', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const { enabled, limits, error: problem } = readSettings(req.body);
  if (problem) return refuse(res, 400, 'VALIDATION_ERROR', problem);
  const gameRoomId = requestRoomId(req);
  const actor = String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await getSettings(conn, gameRoomId, true);
    await conn.query(
      `INSERT INTO mini_game_settings (game_room_id, enabled, limits, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), limits = VALUES(limits), updated_by = VALUES(updated_by)`,
      [gameRoomId, enabled ? 1 : 0, JSON.stringify(limits), actor],
    );
    await writeAuditLog(req.user, before.enabled === enabled ? 'free_games_updated' : enabled ? 'free_games_points_started' : 'free_games_points_stopped', 'settings', 'free_games', {
      before: { enabled: before.enabled, ...before.limits }, after: { enabled, ...limits },
    }, conn);
    await conn.commit();
    return res.json({ success: true, enabled, limits, updatedBy: actor });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save free games settings', error);
  } finally {
    conn.release();
  }
});

const gameName = (game) => GAMES[game]?.name || 'Free game';

module.exports = { router, DEFAULT_LIMITS, GAMES, believable, gameName, readSettings, standing, weekStart };

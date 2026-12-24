// Points on big deposits. A single deposit of at least the room's minimum ($100 unless changed)
// gives points for every dollar, and how many depends on the player's tier. It comes on top of
// Daily Missions, which count every deposit, and of cashback.
//
// It uses the sums of cashback (cashbackService.workOut): the same tiers, periods and Welcome
// Month, where N points per $1 stand for N%. As there, the rules of the moment are locked in with
// each deposit, and a refund takes its points back. Whether a deposit is big enough and its
// points go by the amount the player sent, before PayFe's fees; tiers count it after fees.
const express = require('express');
const db = require('./db');
const { requireAuth, requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { loadConfig } = require('./gameCredit');
const { isFeatureOn } = require('./roomFeatures');
const { toEasternWallTime } = require('./easternTime');
const { COUNTED_DEPOSIT_SQL, getWelcomeWindow, getPeriodLengths } = require('./tierPeriod');
const { shownTierSql } = require('./tierWelcome');
const { TIERS, cents, buildRules, workOut } = require('./cashbackService');

const DEFAULTS = { enabled: false, perDollar: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, minDeposit: 100, startsAt: null, updatedBy: null };
const MAX_PER_DOLLAR = 1000;
const MAX_MIN_DEPOSIT = 100000;
const RECENT = 5;

async function getSettings(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT enabled, bronze, silver, gold, diamond, min_deposit, DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS starts_at, updated_by
     FROM deposit_point_settings WHERE game_room_id = ?`,
    [gameRoomId],
  );
  if (!row) return { ...DEFAULTS, perDollar: { ...DEFAULTS.perDollar } };
  return {
    enabled: Boolean(Number(row.enabled)),
    perDollar: Object.fromEntries(TIERS.map((tier) => [tier, Number(row[tier.toLowerCase()])])),
    minDeposit: Number(row.min_deposit),
    startsAt: row.starts_at,
    updatedBy: row.updated_by,
  };
}

const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

// Pure: the points of each deposit { id, amount, sent, at, rules }, oldest first. rules.scale is
// set when the value of a point changed after the deposit (gameCredit.js).
function pointsFor(deposits, welcome, lengths) {
  return workOut(deposits, welcome, lengths).map(({ parts }, index) => {
    const { amount, sent, rules } = deposits[index];
    if (!rules || cents(sent) < cents(rules.minDeposit) || !cents(amount)) return 0;
    // From the parts, not from the cashback: that is already rounded, and rounding twice is a
    // point off. Points per $1 have up to two decimals, so x 100
    // is a whole number, and dividing last keeps an exact half rounding up.
    const afterFees = parts.reduce((sum, part) => sum + cents(part.amount) * Math.round(part.rate * 100), 0);
    return Math.round((afterFees * cents(sent) * (rules.scale || 1)) / (cents(amount) * 10000));
  });
}

// Called like refreshPlayerCashback, whenever a player's transactions changed.
async function refreshDepositPoints(conn, phone, gameRoomId) {
  const settings = await getSettings(conn, gameRoomId);
  const [storedRows] = await conn.query(
    'SELECT transaction_id, points, deposit, rules FROM deposit_points WHERE game_room_id = ? AND phone = ?',
    [gameRoomId, phone],
  );
  const running = settings.enabled && await isFeatureOn(gameRoomId, 'daily_missions', conn);
  if (!running && !storedRows.length) return;
  const stored = new Map(storedRows.map((row) => [row.transaction_id, row]));
  let rulesNow = null;
  if (running) {
    const [[usage]] = await conn.query('SELECT tier_override FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    const rules = await buildRules(conn, gameRoomId, { rates: settings.perDollar, monthlyLimit: null }, usage?.tier_override || null);
    rulesNow = { ...rules, from: settings.startsAt, minDeposit: settings.minDeposit };
  }
  const [rows] = await conn.query(
    `SELECT transaction_id AS id, transaction_amount AS amount, COALESCE(amount_before_fees, transaction_amount) AS sent,
            DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS at
     FROM transactions WHERE phone = ? AND game_room_id = ? AND ${COUNTED_DEPOSIT_SQL}
     ORDER BY transaction_datetime, transaction_id`,
    [phone, gameRoomId],
  );
  const deposits = rows.map((row) => {
    const old = stored.get(row.id);
    return { ...row, rules: old ? parseJson(old.rules) : rulesNow && row.at >= rulesNow.from ? rulesNow : null };
  });
  const points = pointsFor(deposits, await getWelcomeWindow(conn, gameRoomId), await getPeriodLengths(conn, gameRoomId));
  for (const [index, { id, sent, at, rules }] of deposits.entries()) {
    if (!rules) continue;
    const old = stored.get(id);
    stored.delete(id);
    if (old && Number(old.points) === points[index] && cents(old.deposit) === cents(sent)) continue;
    await conn.query(
      `INSERT INTO deposit_points (game_room_id, transaction_id, phone, deposited_at, deposit, points, rules) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE deposited_at = VALUES(deposited_at), deposit = VALUES(deposit), points = VALUES(points)`,
      [gameRoomId, id, phone, at, sent, points[index], JSON.stringify(rules)],
    );
  }
  // What is left was refunded or removed. The row keeps its rules, in case it is completed again.
  const gone = [...stored.values()].filter((row) => Number(row.points) > 0).map((row) => row.transaction_id);
  if (gone.length) {
    await conn.query('UPDATE deposit_points SET points = 0 WHERE game_room_id = ? AND phone = ? AND transaction_id IN (?)', [gameRoomId, phone, gone]);
  }
}

// What the player sees on Daily Missions, or null when it is off.
async function readPlayerDepositPoints(conn, phone, gameRoomId) {
  const settings = await getSettings(conn, gameRoomId);
  if (!settings.enabled) return null;
  const [[usage]] = await conn.query(`SELECT ${shownTierSql('u')} AS tier FROM customer_usage u WHERE u.phone = ? AND u.game_room_id = ?`, [phone, gameRoomId]);
  const welcome = await getWelcomeWindow(conn, gameRoomId);
  const { pointsPerDollar } = await loadConfig(conn, gameRoomId);
  const [recent] = await conn.query(
    `SELECT DATE_FORMAT(deposited_at, '%Y-%m-%d') AS day, deposit, points FROM deposit_points
     WHERE phone = ? AND game_room_id = ? AND points > 0 ORDER BY deposited_at DESC, transaction_id DESC LIMIT ${RECENT}`,
    [phone, gameRoomId],
  );
  return {
    tier: usage?.tier || (welcome?.active ? 'Diamond' : 'Bronze'), perDollar: settings.perDollar, minDeposit: settings.minDeposit, pointsPerDollar,
    recent: recent.map((row) => ({ day: row.day, deposit: Number(row.deposit), points: Number(row.points) })),
  };
}

// Pure: the settings from the form, or what is wrong with them.
function readSettings(body) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether points on big deposits are on or off.' };
  const perDollar = {};
  for (const tier of TIERS) {
    const value = body.perDollar?.[tier];
    if (typeof value !== 'number' || !(value >= 0 && value <= MAX_PER_DOLLAR) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) {
      return { error: `The ${tier} points must be a number from 0 to ${MAX_PER_DOLLAR}.` };
    }
    perDollar[tier] = Math.round(value * 100) / 100;
  }
  const { minDeposit } = body;
  if (!Number.isInteger(minDeposit) || minDeposit < 1 || minDeposit > MAX_MIN_DEPOSIT) {
    return { error: `The smallest deposit must be a whole dollar amount from $1 to $${MAX_MIN_DEPOSIT.toLocaleString('en-US')}.` };
  }
  return { settings: { enabled: body.enabled, perDollar, minDeposit } };
}

const router = express.Router();
const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

const forForm = async (conn, gameRoomId) => {
  const { startsAt, ...settings } = await getSettings(conn, gameRoomId);
  return { success: true, settings, pointsPerDollar: (await loadConfig(conn, gameRoomId)).pointsPerDollar };
};

// For the player's Tiers page.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    return res.json({ success: true, depositPoints: await readPlayerDepositPoints(db, req.customerPhone, requestRoomId(req)) });
  } catch (error) {
    return serverError(res, 'load deposit points', error);
  }
});

router.get('/settings', requireAuth(), async (req, res) => {
  if (!['supervisor', 'basic'].includes(req.user.role)) return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  try {
    return res.json(await forForm(db, requestRoomId(req)));
  } catch (error) {
    return serverError(res, 'load deposit points', error);
  }
});

// A change counts for deposits made from now on.
router.put('/settings', requireSupervisorAuth, express.json({ limit: '2kb' }), async (req, res) => {
  const { settings, error: problem } = readSettings(req.body);
  if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
  const gameRoomId = requestRoomId(req);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { startsAt, updatedBy, ...before } = await getSettings(conn, gameRoomId);
    const starts = !settings.enabled ? null : before.enabled ? startsAt : toEasternWallTime(new Date().toISOString());
    await conn.query(
      `INSERT INTO deposit_point_settings (game_room_id, enabled, bronze, silver, gold, diamond, min_deposit, starts_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), bronze = VALUES(bronze), silver = VALUES(silver), gold = VALUES(gold),
         diamond = VALUES(diamond), min_deposit = VALUES(min_deposit), starts_at = VALUES(starts_at), updated_by = VALUES(updated_by)`,
      [gameRoomId, settings.enabled ? 1 : 0, ...TIERS.map((tier) => settings.perDollar[tier]), settings.minDeposit, starts, String(req.user.name || req.user.username || 'Supervisor').slice(0, 255)],
    );
    await writeAuditLog(req.user, 'deposit_points_updated', 'settings', 'deposit_points', { before, after: settings }, conn);
    await conn.commit();
    return res.json(await forForm(db, gameRoomId));
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save deposit points', error);
  } finally {
    conn.release();
  }
});

module.exports = { router, getSettings, pointsFor, refreshDepositPoints, readPlayerDepositPoints, readSettings };

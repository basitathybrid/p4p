// Cashback pages: what a player sees, the staff's list of who earned what, and the settings.
// The sums are in cashbackService.js.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { leftSql, requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { loadConfig } = require('./gameCredit');
const { easternDateString, toEasternWallTime } = require('./easternTime');
const { COUNTED_DEPOSIT_SQL, getPeriodLengths, getPeriodDays, lengthAt } = require('./tierPeriod');
const { TIER_RANK } = require('./tierService');
const { customerWelcomeStatus } = require('./tierWelcome');
const service = require('./cashbackService');

const LIST_LIMIT = 100;

const actorName = (req) => String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
const nowWall = () => toEasternWallTime(new Date().toISOString());
const sum = (rows, key) => service.dollars(rows.reduce((total, row) => total + service.cents(row[key]), 0));

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

// One player's cashback: every deposit that earned some, and what of it (`due`) is in their points.
async function readPlayer(conn, phone, gameRoomId) {
  const deposits = (await service.readEarned(conn, gameRoomId, phone)).get(phone) || [];
  const [[{ paid }]] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS paid FROM cashback_payments p WHERE phone = ? AND game_room_id = ? AND undone_at_utc IS NULL
       AND paid_at_utc > ${leftSql('left_at_utc', 'p.phone', 'p.game_room_id')}`,
    [phone, gameRoomId],
  );
  return { paid: Number(paid), ...service.settle(deposits, paid) };
}

// Cashback that starts today also counts what players already deposited today. The supervisor who
// switches it on sees them all on the page, so there is no notification for each one.
async function countTodaysDeposits(conn, gameRoomId) {
  const [players] = await conn.query(
    `SELECT DISTINCT phone FROM transactions WHERE game_room_id = ? AND transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL}`,
    [gameRoomId, `${easternDateString()} 00:00:00`],
  );
  for (const { phone } of players) {
    await conn.beginTransaction();
    await conn.query('SELECT phone FROM customer_usage WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, gameRoomId]);
    await service.refreshPlayerCashback(conn, phone, gameRoomId, { tell: false });
    await conn.commit();
  }
}

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const phone = req.customerPhone;
    const settings = await service.getSettings(db, gameRoomId);
    const player = await readPlayer(db, phone, gameRoomId);
    let current = null;
    if (settings.enabled) {
      const rules = await service.buildRules(db, gameRoomId, settings);
      const free = await customerWelcomeStatus(phone, gameRoomId);
      const [[usage]] = await db.query(
        `SELECT reward_tier, tier_override, DATE_FORMAT(period_from, '%Y-%m-%d %H:%i:%s') AS period_from, DATE_FORMAT(period_ends, '%Y-%m-%d') AS period_ends,
           DATE_FORMAT(counting_from, '%Y-%m-%d %H:%i:%s') AS counting_from
         FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
        [phone, gameRoomId],
      );
      // The tier on the player's own screens: a tier set by hand can only hold it down.
      const earned = usage?.reward_tier || 'Bronze';
      const shown = free.active ? free.tier : earned;
      const tier = usage?.tier_override && TIER_RANK[usage.tier_override] < TIER_RANK[shown] ? usage.tier_override : shown;
      const counting = nowWall() >= rules.from;
      const earnedSince = (from) => (from ? sum(player.deposits.filter((row) => row.at >= from), 'cashback') : 0);
      current = {
        // With what they earned on the way up to this tier; the limit is for each period.
        amount: earnedSince(usage?.counting_from), tier, counting, endsOn: usage?.period_ends || null, days: lengthAt(await getPeriodLengths(db, gameRoomId), usage?.period_from || nowWall()), steps: rules.steps, limit: rules.limit,
        rateNow: rules.steps.find((step) => step.tier === tier).rate,
        limited: rules.limit !== null && earnedSince(usage?.period_from) >= rules.limit,
        startsOn: counting ? null : settings.startDate,
        // The first day that counts in that amount, and Welcome Month while it is on.
        since: usage?.counting_from?.slice(0, 10) || null, welcomeUntil: free.active && free.restarts ? free.endsOn : null,
      };
    }
    const { pointsPerDollar } = await loadConfig(db, gameRoomId);
    return res.json({
      success: true, enabled: settings.enabled, current, pointsPerDollar, earned: sum(player.deposits, 'cashback'), due: player.due, takenBack: player.over,
      deposits: player.deposits.slice(-LIST_LIMIT).reverse(),
    });
  } catch (error) {
    return serverError(res, 'load cashback', error);
  }
});

// The staff page: the settings, who earned cashback, and what staff loaded when that was done by hand.
const playerIds = (row) => ({ mobileId: row.player_mobile_id || '', playerId: row.player_id == null ? '' : String(row.player_id) });

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await service.getSettings(db, gameRoomId);
    const [[free]] = await db.query("SELECT tier, DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn FROM tier_welcome_month WHERE game_room_id = ? AND enabled = 1 AND ends_at > UTC_TIMESTAMP()", [gameRoomId]);
    const rules = await service.buildRules(db, gameRoomId, settings);
    const [[earners], [[totals]], [loaded]] = await Promise.all([
      db.query(
        `SELECT d.phone, a.name, a.player_mobile_id, a.player_id, COUNT(*) AS deposits, SUM(d.deposit) AS deposited, SUM(d.amount) AS earned, DATE_FORMAT(MAX(d.deposited_at), '%Y-%m-%d') AS last_day
         FROM cashback_deposits d JOIN applications a ON a.phone = d.phone AND a.game_room_id = d.game_room_id
         WHERE d.game_room_id = ? AND d.amount > 0 GROUP BY d.phone, a.name, a.player_mobile_id, a.player_id ORDER BY MAX(d.deposited_at) DESC, d.phone LIMIT ${LIST_LIMIT}`,
        [gameRoomId],
      ),
      db.query(
        `SELECT COALESCE(SUM(d.amount), 0) AS earned, COUNT(DISTINCT d.phone) AS players
         FROM cashback_deposits d JOIN applications a ON a.phone = d.phone AND a.game_room_id = d.game_room_id
         WHERE d.game_room_id = ? AND d.amount > 0`,
        [gameRoomId],
      ),
      db.query(
        `SELECT p.id, p.phone, a.name, a.player_mobile_id, a.player_id, p.amount, p.game_name, p.game_username, p.paid_by, DATE_FORMAT(p.paid_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS paid_at
         FROM cashback_payments p JOIN applications a ON a.phone = p.phone AND a.game_room_id = p.game_room_id
         WHERE p.game_room_id = ? AND p.undone_at_utc IS NULL ORDER BY p.id DESC LIMIT ${LIST_LIMIT}`,
        [gameRoomId],
      ),
    ]);
    return res.json({
      success: true, settings, today: easternDateString(), periodDays: await getPeriodDays(db, gameRoomId),
      minimums: Object.fromEntries(rules.steps.map((step) => [step.tier, step.minimum])),
      welcome: free || null,
      earnsFrom: settings.enabled ? settings.startDate : null,
      earned: Number(totals.earned), players: Number(totals.players),
      earners: earners.map((row) => ({ phone: row.phone, name: row.name, ...playerIds(row), deposits: Number(row.deposits), deposited: Number(row.deposited), earned: Number(row.earned), lastDay: row.last_day })),
      loaded: loaded.map((row) => ({
        id: Number(row.id), phone: row.phone, name: row.name, ...playerIds(row), amount: Number(row.amount), paidAt: row.paid_at, paidBy: row.paid_by || '',
        game: row.game_name || '', gameUsername: row.game_username || '',
      })),
    });
  } catch (error) {
    return serverError(res, 'load cashback list', error);
  }
});

// The rates, for Tier Configuration.
router.get('/settings', requireSupervisorAuth, async (req, res) => {
  try {
    const { enabled, rates } = await service.getSettings(db, requestRoomId(req));
    return res.json({ success: true, enabled, rates });
  } catch (error) {
    return serverError(res, 'load cashback rates', error);
  }
});

router.put('/settings', requireSupervisorAuth, requireMaster, express.json({ limit: '4kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await service.getSettings(conn, gameRoomId);
    const { settings, error: problem } = service.readSettings(req.body, before);
    if (problem) {
      await conn.rollback();
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
    }
    const values = [settings.enabled ? 1 : 0, ...service.TIERS.map((tier) => settings.rates[tier]), settings.monthlyLimit, settings.startDate, actorName(req)];
    await conn.query(
      `INSERT INTO cashback_settings (game_room_id, enabled, bronze_rate, silver_rate, gold_rate, diamond_rate, monthly_limit, start_date, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), bronze_rate = VALUES(bronze_rate), silver_rate = VALUES(silver_rate),
         gold_rate = VALUES(gold_rate), diamond_rate = VALUES(diamond_rate), monthly_limit = VALUES(monthly_limit),
         start_date = VALUES(start_date), updated_by = VALUES(updated_by)`,
      [gameRoomId, ...values],
    );
    delete before.updatedBy;
    await writeAuditLog(req.user, 'cashback_settings_updated', 'settings', 'cashback', { before, after: settings }, conn);
    await conn.commit();
    if (settings.enabled && settings.startDate === easternDateString()) await countTodaysDeposits(conn, gameRoomId);
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save cashback settings', error);
  } finally {
    conn.release();
  }
});

// A staff page still open from before cashback went into points must not pay it a second time.
router.post(['/payments', '/payments/:id/undo'], requireSupervisorAuth, (req, res) => res.status(410).json({
  success: false, code: 'GONE', message: 'Please don’t load cashback any more: it now goes into the player’s points by itself. Refresh this page.',
}));

module.exports = { router };

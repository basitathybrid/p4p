// Each player has their own period of 30 days, US Eastern. It starts with a deposit; every
// deposit in it counts together, and the day after it everything goes back to $0 and Bronze.
// The next period starts with the player's next deposit.
//
// Supervisors can change the number of days. tier_period_lengths keeps every change with its
// time, and a period has the length that was set when it started: a player keeps the end date
// they were shown, and old deposits are always counted the same way.
//
// customer_usage holds the period a player is in: period_volume, period_from (Eastern clock
// time), period_ends (its last day) and reward_tier. A player's own deposits bring it up to
// date (refreshPlayerRewards); the timed check here ends the periods that are over.
//
// Diamond Welcome Month is the one exception: it starts everyone from $0, everything deposited
// while it is on counts together, and those deposits decide the tier when it ends and for the
// rest of a period that starts on its last day. A free tier that only lifts players (Silver, Gold or
// a few days of Diamond, restarts = 0) leaves their periods alone.
//
// Cashback follows the same periods: see cashbackService.js.
const db = require('./db');
const { easternDateString, addDays, toEasternWallTime } = require('./easternTime');
const { getTierThresholds, tierForVolume } = require('./tierService');
const { leftSql } = require('./gameRooms');

const CHECK_SECONDS = 60;
const DEFAULT_DAYS = 30;
const MIN_DAYS = 7;
const MAX_DAYS = 365;

// A deposit that counts for tiers and cashback: completed, and sent to the game room.
const COUNTED_DEPOSIT_SQL = "transaction_type = 'send' AND LOWER(TRIM(transaction_status)) = 'completed' AND NULLIF(TRIM(gr_name), '') IS NOT NULL";

// The last of the `days` days that start on `day`.
const periodEnd = (day, days) => addDays(day, days - 1);
const cents = (value) => Math.round(Number(value || 0) * 100);

const nowWall = () => toEasternWallTime(new Date().toISOString());

// Every length a room has set, oldest first: { at, days }, from when (Eastern clock time).
async function getPeriodLengths(conn, gameRoomId) {
  const [rows] = await conn.query(
    "SELECT days, DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS at FROM tier_period_lengths WHERE game_room_id = ? ORDER BY starts_at, id",
    [gameRoomId],
  );
  return rows;
}

// Pure: the length of a period that starts at `at`.
const lengthAt = (lengths, at) => Number(lengths.findLast((length) => length.at <= at)?.days || DEFAULT_DAYS);

// The length new periods get now.
const getPeriodDays = async (conn, gameRoomId) => lengthAt(await getPeriodLengths(conn, gameRoomId), nowWall());

const validPeriodDays = (days) => Number.isInteger(days) && days >= MIN_DAYS && days <= MAX_DAYS;

const setPeriodDays = (conn, gameRoomId, days, setBy) => conn.query(
  'INSERT INTO tier_period_lengths (game_room_id, days, starts_at, set_by) VALUES (?, ?, ?, ?)',
  [gameRoomId, days, nowWall(), setBy],
);

// The last Diamond Welcome Month of a room, as Eastern clock times, or null:
// { active, endsOn, from, to, keptUntil }. Deposits from `from` until just before `to` were made
// during it, and count for the tier through keptUntil.
async function getWelcomeWindow(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT DATE_FORMAT(IF(restarts, started_at, counted_started_at), '%Y-%m-%dT%H:%i:%sZ') AS started,
            DATE_FORMAT(IF(restarts, COALESCE(ended_at, ends_at), counted_ended_at), '%Y-%m-%dT%H:%i:%sZ') AS ended,
            DATE_FORMAT(IF(restarts, ends_on, counted_ends_on), '%Y-%m-%d') AS ends_on, (restarts AND enabled = 1 AND ends_at > UTC_TIMESTAMP()) AS active
     FROM tier_welcome_month WHERE game_room_id = ? AND started_at IS NOT NULL`,
    [gameRoomId],
  );
  if (!row?.started || !row.ended) return null;
  // The timed check notes the end a few minutes late; the month really ends at midnight.
  const midnight = `${addDays(row.ends_on, 1)} 00:00:00`;
  const ended = toEasternWallTime(row.ended);
  const to = ended < midnight ? ended : midnight;
  const lastDay = to === midnight ? row.ends_on : to.slice(0, 10);
  const from = toEasternWallTime(row.started);
  const days = lengthAt(await getPeriodLengths(conn, gameRoomId), from);
  return { active: Boolean(Number(row.active)), endsOn: row.ends_on, from, to, keptUntil: periodEnd(lastDay, days) };
}

// The free tier that lifts players without restarting them, now or last, as Eastern clock times:
// { active, tier, endsOn, from, to }, or null.
async function getLift(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT tier, DATE_FORMAT(started_at, '%Y-%m-%dT%H:%i:%sZ') AS started, DATE_FORMAT(LEAST(COALESCE(ended_at, ends_at), ends_at), '%Y-%m-%dT%H:%i:%sZ') AS ended,
            DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on, (enabled = 1 AND ends_at > UTC_TIMESTAMP()) AS active
     FROM tier_welcome_month WHERE game_room_id = ? AND restarts = 0 AND started_at IS NOT NULL`,
    [gameRoomId],
  );
  if (!row?.started || !row.ended) return null;
  return { active: Boolean(Number(row.active)), tier: row.tier, endsOn: row.ends_on, from: toEasternWallTime(row.started), to: toEasternWallTime(row.ended) };
}

// Pure: the period each deposit falls in, as { from, ends }; deposits of the same period get the
// same object. `deposits` are all of one player's counted deposits, { at }, oldest first, and
// welcomeOf gives the Welcome Month that matters for one, if any.
function assignPeriods(deposits, welcomeOf, lengths = []) {
  let period = null;
  return deposits.map((deposit) => {
    const day = deposit.at.slice(0, 10);
    const welcome = welcomeOf(deposit);
    const sinceWelcome = welcome && deposit.at >= welcome.from;
    if (!period || day > period.ends || (sinceWelcome && period.from < welcome.from)) {
      period = sinceWelcome && deposit.at < welcome.to
        ? { from: welcome.from, ends: welcome.keptUntil }
        : { from: deposit.at, ends: periodEnd(day, lengthAt(lengths, deposit.at)) };
    }
    return period;
  });
}

const NO_PERIOD = { volume: 0, from: null, ends: null };

// Pure: the period a player is in on `today`: { volume, from, ends }.
function currentPeriod(deposits, welcome, today, lengths = []) {
  const periods = assignPeriods(deposits, () => welcome, lengths);
  const last = periods.at(-1);
  // A Welcome Month since their last deposit started them from $0.
  if (!last || last.ends < today || (welcome && last.from < welcome.from)) return NO_PERIOD;
  const total = deposits.reduce((sum, deposit, index) => (periods[index] === last ? sum + cents(deposit.amount) : sum), 0);
  return { volume: total / 100, ...last };
}

// Counts players again from their stored deposits: one player, or everyone in a room.
async function recountPlayers(conn, gameRoomId, { phone = null, now = new Date(), thresholds = null } = {}) {
  const only = phone ? ' AND phone = ?' : '';
  const params = [gameRoomId, ...(phone ? [phone] : [])];
  // Locked first, so a deposit coming in right now is counted before or after this, never missed.
  const [players] = await conn.query(`SELECT phone, reward_tier FROM customer_usage WHERE game_room_id = ?${only} FOR UPDATE`, params);
  if (!players.length) return [];
  const [rows] = await conn.query(
    `SELECT phone, transaction_amount AS amount, DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS at FROM transactions
     WHERE game_room_id = ?${only} AND ${COUNTED_DEPOSIT_SQL}
       AND transaction_datetime > ${leftSql('left_at_eastern', 'transactions.phone', 'transactions.game_room_id')} ORDER BY transaction_datetime, transaction_id`,
    params,
  );
  const deposits = new Map(players.map((player) => [player.phone, []]));
  for (const row of rows) deposits.get(row.phone)?.push(row);
  const welcome = await getWelcomeWindow(conn, gameRoomId);
  const lengths = await getPeriodLengths(conn, gameRoomId);
  const tiers = thresholds || await getTierThresholds(conn, gameRoomId);
  const today = easternDateString(now);
  const results = [];
  for (const player of players) {
    const { volume, from, ends } = currentPeriod(deposits.get(player.phone), welcome, today, lengths);
    const tier = tierForVolume(volume, tiers);
    await conn.query(
      'UPDATE customer_usage SET period_volume = ?, period_from = ?, period_ends = ?, reward_tier = ?, tier_day = ? WHERE phone = ? AND game_room_id = ?',
      [volume, from, ends, tier, today, player.phone, gameRoomId],
    );
    results.push({ phone: player.phone, previousTier: player.reward_tier, tier });
  }
  return results;
}

// Ends the periods that are over. Running late (or twice) gives the same answer.
async function startTierDay({ now = new Date() } = {}) {
  const day = easternDateString(now);
  const [[{ due }]] = await db.query("SELECT COUNT(*) AS due FROM customer_usage WHERE period_ends < ? OR tier_day = ''", [day]);
  if (!Number(due)) return 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // After an update that changes how tiers are counted, everyone is counted once.
    const [rooms] = await conn.query("SELECT DISTINCT game_room_id AS id FROM customer_usage WHERE tier_day = ''");
    for (const room of rooms) await recountPlayers(conn, room.id, { now });
    // Players who were shown above Bronze are told, unless a tier set by hand already held them
    // there. While a tier is free nobody goes below it, so only players above it are told.
    const free = `COALESCE((SELECT twm.tier + 0 FROM tier_welcome_month twm
      WHERE twm.game_room_id = u.game_room_id AND twm.enabled = 1 AND (twm.restarts = 1 OR twm.ends_at > UTC_TIMESTAMP())), 1)`;
    await conn.query(
      `INSERT INTO notifications
         (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
       SELECT 'customer', a.phone, 'Your tier starts again',
         CONCAT('You are now ', ELT(${free}, 'Bronze', 'Silver', 'Gold', 'Diamond'), ' and your deposits start again from $0. Your next deposit starts a new ', COALESCE(
           (SELECT l.days FROM tier_period_lengths l WHERE l.game_room_id = a.game_room_id ORDER BY l.starts_at DESC, l.id DESC LIMIT 1), ${DEFAULT_DAYS}
         ), ' days. Your points stay.'),
         'info', LEFT(CONCAT(?, a.phone), 128), '/customer/tiers', ?, a.game_room_id
       FROM customer_usage u
       JOIN applications a ON a.phone = u.phone AND a.game_room_id = u.game_room_id AND a.status = 'approved'
       WHERE u.period_ends < ? AND u.reward_tier + 0 > ${free} AND (u.tier_override IS NULL OR u.tier_override + 0 > ${free})
       ON DUPLICATE KEY UPDATE id = id`,
      [`tier-day:${day}:`, JSON.stringify({ kind: 'tier_day', actionLabel: 'View my tier' }), day],
    );
    await conn.query(
      "UPDATE customer_usage SET period_volume = 0, period_from = NULL, period_ends = NULL, reward_tier = 'Bronze', tier_day = ? WHERE period_ends < ?",
      [day, day],
    );
    await conn.commit();
    return Number(due);
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Awaited before the server takes requests, so nobody sees an old tier after a restart.
async function startTierDayJobs() {
  const run = () => startTierDay().catch((error) => console.error('daily tier check failed:', error));
  await run();
  setInterval(run, CHECK_SECONDS * 1000).unref();
}

module.exports = {
  COUNTED_DEPOSIT_SQL, MIN_DAYS, MAX_DAYS, getPeriodLengths, lengthAt, getPeriodDays, validPeriodDays, setPeriodDays,
  getWelcomeWindow, getLift, assignPeriods, currentPeriod, recountPlayers, startTierDay, startTierDayJobs,
};

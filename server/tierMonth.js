// Tiers run by calendar month, US Eastern: a player's tier comes from what they deposited this
// month, and everyone starts again at Bronze on the 1st. customer_usage.month_key says which
// month its month_volume and reward_tier are for. A player's own deposits bring their row up
// to date (refreshPlayerRewards); the timed check here moves everyone else to the new month.
//
// Diamond Welcome Month is the one exception: what a player deposits between its first and last
// day (customer_usage.welcome_volume) decides their tier when it ends, whatever months it
// covers. They keep at least that tier until the monthly reset takes over again.
const db = require('./db');
const { easternDateString, addDays, toEasternWallTime } = require('./easternTime');

const CHECK_SECONDS = 60;

const monthKey = (now = new Date()) => easternDateString(now).slice(0, 7);

function addMonths(key, count) {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + count, 1)).toISOString().slice(0, 7);
}

// Midnight Eastern on the 1st, as Eastern clock time: how transactions are stored.
const monthStartWall = (key) => `${key}-01 00:00:00`;

// "2027-02" -> "February"
const monthName = (key) => new Date(`${key}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

// A deposit that counts for tiers and cashback: completed, and sent to the game room.
const COUNTED_DEPOSIT_SQL = "transaction_type = 'send' AND LOWER(TRIM(transaction_status)) = 'completed' AND NULLIF(TRIM(gr_name), '') IS NOT NULL";

// The last month that keeps the Welcome Month tier, from the Eastern clock time it ended: the
// month it ended in, or the month after when it ended past the 15th, so the tier players
// earned always lasts at least two weeks.
function keptThroughMonth(endWall) {
  const month = endWall.slice(0, 7);
  return Number(endWall.slice(8, 10)) <= 15 ? month : addMonths(month, 1);
}

const lastDayOf = (month) => addDays(`${addMonths(month, 1)}-01`, -1);

// The last Diamond Welcome Month of a room, as Eastern clock times, or null:
// { active, endsOn, window: [from, to], keptMonth, keptUntil }. Deposits in the window earn no
// cashback, and decide the tier until the end of keptMonth.
async function getWelcomeWindow(conn, gameRoomId) {
  const [[row]] = await conn.query(
    `SELECT DATE_FORMAT(started_at, '%Y-%m-%dT%H:%i:%sZ') AS started, DATE_FORMAT(COALESCE(ended_at, ends_at), '%Y-%m-%dT%H:%i:%sZ') AS ended,
            DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on, (enabled = 1 AND ends_at > UTC_TIMESTAMP()) AS active
     FROM tier_welcome_month WHERE game_room_id = ? AND started_at IS NOT NULL`,
    [gameRoomId],
  );
  if (!row?.started || !row.ended) return null;
  // The timed check notes the end a few minutes late; the month really ends at midnight.
  const midnight = `${addDays(row.ends_on, 1)} 00:00:00`;
  const ended = toEasternWallTime(row.ended);
  const window = [toEasternWallTime(row.started), ended < midnight ? ended : midnight];
  const keptMonth = keptThroughMonth(window[1]);
  return { active: Boolean(Number(row.active)), endsOn: row.ends_on, window, keptMonth, keptUntil: lastDayOf(keptMonth) };
}

// Whether Welcome Month deposits have a say in the tiers of `month`.
const welcomeCounts = (welcome, month) => Boolean(welcome) && month >= welcome.window[0].slice(0, 7) && month <= welcome.keptMonth;

// SQL pieces that work out players' tiers from their stored deposits. u is customer_usage.
async function tierCount(conn, key, gameRoomId) {
  const [rooms] = await conn.query('SELECT game_room_id FROM tier_welcome_month WHERE started_at IS NOT NULL');
  const windows = [];
  for (const { game_room_id: id } of rooms) {
    if (gameRoomId && Number(id) !== Number(gameRoomId)) continue;
    const welcome = await getWelcomeWindow(conn, id);
    if (welcomeCounts(welcome, key)) windows.push([id, ...welcome.window]);
  }
  const inWindow = windows.map(() => '(game_room_id = ? AND transaction_datetime >= ? AND transaction_datetime < ?)').join(' OR ') || 'FALSE';
  return {
    joins: `LEFT JOIN (
         SELECT phone, game_room_id, SUM(transaction_amount) AS volume FROM transactions
         WHERE transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL} GROUP BY phone, game_room_id
       ) month_deposits ON month_deposits.phone = u.phone AND month_deposits.game_room_id = u.game_room_id
       LEFT JOIN (
         SELECT phone, game_room_id, SUM(transaction_amount) AS volume FROM transactions
         WHERE (${inWindow}) AND ${COUNTED_DEPOSIT_SQL} GROUP BY phone, game_room_id
       ) welcome_deposits ON welcome_deposits.phone = u.phone AND welcome_deposits.game_room_id = u.game_room_id`,
    params: [monthStartWall(key), ...windows.flat()],
    tier: `COALESCE((
             SELECT threshold.tier_name FROM tier_thresholds threshold
             WHERE threshold.game_room_id = u.game_room_id
               AND threshold.minimum_volume <= GREATEST(COALESCE(month_deposits.volume, 0), COALESCE(welcome_deposits.volume, 0))
             ORDER BY threshold.minimum_volume DESC LIMIT 1), 'Bronze')`,
  };
}

async function countTiers(conn, count, key, where, whereParams) {
  const [result] = await conn.query(
    `UPDATE customer_usage u
     ${count.joins}
     SET u.month_volume = COALESCE(month_deposits.volume, 0),
         u.welcome_volume = COALESCE(welcome_deposits.volume, 0),
         u.reward_tier = ${count.tier},
         u.month_key = ?
     WHERE ${where}`,
    [...count.params, key, ...whereParams],
  );
  return result.affectedRows;
}

// Counts one room's tiers again, when a new Welcome Month replaces the last one.
async function recountRoomTiers(conn, gameRoomId, { now = new Date() } = {}) {
  const key = monthKey(now);
  return countTiers(conn, await tierCount(conn, key, gameRoomId), key, 'u.game_room_id = ?', [gameRoomId]);
}

// Moves every player still on an earlier month to this one. Their deposits are counted again
// from the 1st, so running late (or twice) gives the same answer.
async function startTierMonth({ now = new Date() } = {}) {
  const key = monthKey(now);
  const [[{ behind }]] = await db.query('SELECT COUNT(*) AS behind FROM customer_usage WHERE month_key <> ?', [key]);
  if (!Number(behind)) return 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const count = await tierCount(conn, key);
    // Only players who lose a tier are told. During Diamond Welcome Month nobody is: they are
    // shown as Diamond, and get a message when it ends.
    await conn.query(
      `INSERT INTO notifications
         (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
       SELECT 'customer', a.phone, 'A new month has started',
         CASE WHEN ${count.tier} = 'Bronze' THEN ? ELSE CONCAT('You start this month at ', ${count.tier}, '. Every deposit moves you up. Your points stay.') END,
         'info', LEFT(CONCAT(?, a.phone), 128), '/customer/tiers', ?, a.game_room_id
       FROM customer_usage u
       JOIN applications a ON a.phone = u.phone AND a.game_room_id = u.game_room_id AND a.status = 'approved'
       ${count.joins}
       WHERE u.month_key <> '' AND u.month_key < ?
         AND FIELD(${count.tier}, 'Bronze', 'Silver', 'Gold', 'Diamond') < u.reward_tier + 0
         AND NOT EXISTS (SELECT 1 FROM tier_welcome_month twm WHERE twm.game_room_id = u.game_room_id AND twm.enabled = 1)
       ON DUPLICATE KEY UPDATE id = id`,
      ['Tiers begin again at Bronze, and every deposit moves you up. Your points stay.', `tier-month:${key}:`,
        JSON.stringify({ kind: 'tier_month', actionLabel: 'View my tier' }), ...count.params, key],
    );
    const moved = await countTiers(conn, count, key, 'u.month_key <> ?', [key]);
    await conn.commit();
    return moved;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Awaited before the server takes requests, so nobody sees last month's tier after a restart.
async function startTierMonthJobs() {
  const run = () => startTierMonth().catch((error) => console.error('new tier month failed:', error));
  await run();
  setInterval(run, CHECK_SECONDS * 1000).unref();
}

module.exports = {
  monthKey, addMonths, monthStartWall, monthName, COUNTED_DEPOSIT_SQL,
  keptThroughMonth, getWelcomeWindow, welcomeCounts, recountRoomTiers, startTierMonth, startTierMonthJobs,
};

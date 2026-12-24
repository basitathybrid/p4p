// Tiers run on a rolling 30 days, US Eastern: a deposit counts on its own day and the 29 days
// after it, then drops off at midnight. customer_usage.tier_day says which day recent_volume,
// welcome_volume and reward_tier were counted for. A player's own deposits bring their row up
// to date (refreshPlayerRewards); the timed check here counts everyone again each new day.
//
// Diamond Welcome Month is the one exception: everything a player deposits while it is on
// (welcome_volume) counts as if made on its last day, so it decides their tier when it ends
// and for the 29 days after.
//
// Cashback is separate and goes by calendar month; its month helpers live here too.
const db = require('./db');
const { easternDateString, addDays, toEasternWallTime } = require('./easternTime');

const CHECK_SECONDS = 60;
const TIER_DAYS = 30;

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

// The last day a deposit made on `day` counts, and the first moment that counts on `day`.
const countsUntil = (day) => addDays(day, TIER_DAYS - 1);
const recentStartWall = (day) => `${addDays(day, 1 - TIER_DAYS)} 00:00:00`;

// The last Diamond Welcome Month of a room, as Eastern clock times, or null:
// { active, endsOn, window: [from, to], keptUntil }. Deposits in the window earn no cashback,
// and have a say in the tier through keptUntil.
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
  const lastDay = window[1] === midnight ? row.ends_on : window[1].slice(0, 10);
  return { active: Boolean(Number(row.active)), endsOn: row.ends_on, window, keptUntil: countsUntil(lastDay) };
}

// Whether Welcome Month deposits have a say in the tiers of `day`.
const welcomeCounts = (welcome, day) => Boolean(welcome) && day >= welcome.window[0].slice(0, 10) && day <= welcome.keptUntil;

// Pure: the last day a player keeps `tier` if they deposit nothing more, or null for the first
// tier. `deposits` are { day, amount } from the last 30 days.
function tierLastsUntil({ tier, today, deposits, thresholds, welcomeVolume = 0, welcomeUntil = null }) {
  const minimum = Number(thresholds.find((threshold) => threshold.name === tier)?.minimum);
  if (!tier || tier === 'Bronze' || !Number.isFinite(minimum)) return null;
  let last = welcomeUntil && Number(welcomeVolume) >= minimum ? welcomeUntil : today;
  for (let day = today; day <= countsUntil(today); day = addDays(day, 1)) {
    const cents = deposits.reduce((sum, deposit) => (countsUntil(deposit.day) >= day ? sum + Math.round(Number(deposit.amount) * 100) : sum), 0);
    if (cents < Math.round(minimum * 100)) break;
    if (day > last) last = day;
  }
  return last;
}

async function readTierLastsUntil(conn, phone, gameRoomId, { tier, thresholds, welcomeVolume, welcomeUntil }) {
  if (!tier || tier === 'Bronze') return null;
  const today = easternDateString();
  const [deposits] = await conn.query(
    `SELECT DATE_FORMAT(transaction_datetime, '%Y-%m-%d') AS day, SUM(transaction_amount) AS amount FROM transactions
     WHERE phone = ? AND game_room_id = ? AND transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL} GROUP BY day`,
    [phone, gameRoomId, recentStartWall(today)],
  );
  return tierLastsUntil({ tier, today, deposits, thresholds, welcomeVolume, welcomeUntil });
}

// SQL pieces that work out players' tiers from their stored deposits. u is customer_usage.
async function tierCount(conn, day, gameRoomId) {
  const [rooms] = await conn.query('SELECT game_room_id FROM tier_welcome_month WHERE started_at IS NOT NULL');
  const windows = [];
  for (const { game_room_id: id } of rooms) {
    if (gameRoomId && Number(id) !== Number(gameRoomId)) continue;
    const welcome = await getWelcomeWindow(conn, id);
    if (welcomeCounts(welcome, day)) windows.push([id, ...welcome.window]);
  }
  const inWindow = windows.map(() => '(game_room_id = ? AND transaction_datetime >= ? AND transaction_datetime < ?)').join(' OR ') || 'FALSE';
  return {
    joins: `LEFT JOIN (
         SELECT phone, game_room_id, SUM(transaction_amount) AS volume FROM transactions
         WHERE transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL} GROUP BY phone, game_room_id
       ) recent_deposits ON recent_deposits.phone = u.phone AND recent_deposits.game_room_id = u.game_room_id
       LEFT JOIN (
         SELECT phone, game_room_id, SUM(transaction_amount) AS volume FROM transactions
         WHERE (${inWindow}) AND ${COUNTED_DEPOSIT_SQL} GROUP BY phone, game_room_id
       ) welcome_deposits ON welcome_deposits.phone = u.phone AND welcome_deposits.game_room_id = u.game_room_id`,
    params: [recentStartWall(day), ...windows.flat()],
    tier: `COALESCE((
             SELECT threshold.tier_name FROM tier_thresholds threshold
             WHERE threshold.game_room_id = u.game_room_id
               AND threshold.minimum_volume <= GREATEST(COALESCE(recent_deposits.volume, 0), COALESCE(welcome_deposits.volume, 0))
             ORDER BY threshold.minimum_volume DESC LIMIT 1), 'Bronze')`,
  };
}

async function countTiers(conn, count, day, where, whereParams) {
  const [result] = await conn.query(
    `UPDATE customer_usage u
     ${count.joins}
     SET u.recent_volume = COALESCE(recent_deposits.volume, 0),
         u.welcome_volume = COALESCE(welcome_deposits.volume, 0),
         u.reward_tier = ${count.tier},
         u.tier_day = ?
     WHERE ${where}`,
    [...count.params, day, ...whereParams],
  );
  return result.affectedRows;
}

// Counts one room's tiers again, when a new Welcome Month replaces the last one.
async function recountRoomTiers(conn, gameRoomId, { now = new Date() } = {}) {
  const day = easternDateString(now);
  return countTiers(conn, await tierCount(conn, day, gameRoomId), day, 'u.game_room_id = ?', [gameRoomId]);
}

// Counts every player not counted yet today. Everything is added up again from the stored
// deposits, so running late (or twice) gives the same answer.
async function startTierDay({ now = new Date() } = {}) {
  const day = easternDateString(now);
  const [[{ behind }]] = await db.query('SELECT COUNT(*) AS behind FROM customer_usage WHERE tier_day <> ?', [day]);
  if (!Number(behind)) return 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const count = await tierCount(conn, day);
    // Players whose older deposits dropped off are told their new tier. During Diamond Welcome
    // Month nobody is: they are shown as Diamond, and get a message when it ends.
    await conn.query(
      `INSERT INTO notifications
         (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
       SELECT 'customer', a.phone, 'Your tier has changed',
         CONCAT('You are now ', ${count.tier}, '. Tiers count your deposits from the last ${TIER_DAYS} days, and new deposits move you up. Your points stay.'),
         'info', LEFT(CONCAT(?, a.phone), 128), '/customer/tiers', ?, a.game_room_id
       FROM customer_usage u
       JOIN applications a ON a.phone = u.phone AND a.game_room_id = u.game_room_id AND a.status = 'approved'
       ${count.joins}
       WHERE u.tier_day <> '' AND u.tier_day < ?
         AND FIELD(${count.tier}, 'Bronze', 'Silver', 'Gold', 'Diamond') < u.reward_tier + 0
         AND (u.tier_override IS NULL OR FIELD(${count.tier}, 'Bronze', 'Silver', 'Gold', 'Diamond') < u.tier_override + 0)
         AND NOT EXISTS (SELECT 1 FROM tier_welcome_month twm WHERE twm.game_room_id = u.game_room_id AND twm.enabled = 1)
       ON DUPLICATE KEY UPDATE id = id`,
      [`tier-day:${day}:`, JSON.stringify({ kind: 'tier_day', actionLabel: 'View my tier' }), ...count.params, day],
    );
    const counted = await countTiers(conn, count, day, 'u.tier_day <> ?', [day]);
    await conn.commit();
    return counted;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Awaited before the server takes requests, so nobody sees an old tier after a restart.
async function startTierDayJobs() {
  const run = () => startTierDay().catch((error) => console.error('daily tier count failed:', error));
  await run();
  setInterval(run, CHECK_SECONDS * 1000).unref();
}

module.exports = {
  monthKey, addMonths, monthStartWall, monthName, COUNTED_DEPOSIT_SQL,
  recentStartWall, getWelcomeWindow, welcomeCounts, tierLastsUntil, readTierLastsUntil,
  recountRoomTiers, startTierDay, startTierDayJobs,
};

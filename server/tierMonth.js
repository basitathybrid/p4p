// Tiers run by calendar month, US Eastern: a player's tier comes from what they deposited this
// month, and everyone starts again at Bronze on the 1st. customer_usage.month_key says which
// month its month_volume and reward_tier are for. A player's own deposits bring their row up
// to date (refreshPlayerRewards); the timed check here moves everyone else to the new month.
const db = require('./db');
const { easternDateString } = require('./easternTime');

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

// Moves every player still on an earlier month to this one. Their deposits are counted again
// from the 1st, so running late (or twice) gives the same answer.
async function startTierMonth({ now = new Date() } = {}) {
  const key = monthKey(now);
  const [[{ behind }]] = await db.query('SELECT COUNT(*) AS behind FROM customer_usage WHERE month_key <> ?', [key]);
  if (!Number(behind)) return 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Only players who lose a tier are told. During Diamond Welcome Month nobody is: they are
    // shown as Diamond, and get a message when it ends.
    await conn.query(
      `INSERT INTO notifications
         (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
       SELECT 'customer', a.phone, 'A new month has started', ?, 'info', LEFT(CONCAT(?, a.phone), 128), '/customer/tiers', ?, a.game_room_id
       FROM customer_usage u
       JOIN applications a ON a.phone = u.phone AND a.game_room_id = u.game_room_id AND a.status = 'approved'
       WHERE u.month_key <> '' AND u.month_key < ? AND u.reward_tier <> 'Bronze'
         AND NOT EXISTS (SELECT 1 FROM tier_welcome_month twm WHERE twm.game_room_id = u.game_room_id AND twm.enabled = 1)
       ON DUPLICATE KEY UPDATE id = id`,
      ['Tiers begin again at Bronze, and every deposit moves you up. Your points stay.', `tier-month:${key}:`,
        JSON.stringify({ kind: 'tier_month', actionLabel: 'View my tier' }), key],
    );
    const [result] = await conn.query(
      `UPDATE customer_usage u
       LEFT JOIN (
         SELECT phone, game_room_id, SUM(transaction_amount) AS volume FROM transactions
         WHERE transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL} GROUP BY phone, game_room_id
       ) month_deposits ON month_deposits.phone = u.phone AND month_deposits.game_room_id = u.game_room_id
       SET u.month_volume = COALESCE(month_deposits.volume, 0),
           u.reward_tier = COALESCE((
             SELECT threshold.tier_name FROM tier_thresholds threshold
             WHERE threshold.game_room_id = u.game_room_id AND threshold.minimum_volume <= COALESCE(month_deposits.volume, 0)
             ORDER BY threshold.minimum_volume DESC LIMIT 1), 'Bronze'),
           u.month_key = ?
       WHERE u.month_key <> ?`,
      [monthStartWall(key), key, key],
    );
    await conn.commit();
    return result.affectedRows;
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

module.exports = { monthKey, addMonths, monthStartWall, monthName, COUNTED_DEPOSIT_SQL, startTierMonth, startTierMonthJobs };

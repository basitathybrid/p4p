// The numbers behind the four boxes on a player's home page, for one game room.
const { getPointsSummary, loadConfig } = require('./gameCredit');
const { claimWindow } = require('./claimDay');
const { easternDateString, easternIso } = require('./easternTime');
const { COUNTED_DEPOSIT_SQL } = require('./tierPeriod');

// Midnight Eastern on the 1st of this month: as Eastern clock time (how transactions are
// stored) and as UTC "YYYY-MM-DD HH:MM:SS" (for times the database stamped itself).
function monthStart(now = new Date()) {
  const eastern = `${easternDateString(now).slice(0, 7)}-01 00:00:00`;
  return { eastern, utc: new Date(easternIso(eastern)).toISOString().slice(0, 19).replace('T', ' ') };
}

// A deposit is a 'send' to the game room, as for tiers. Its amount is what the
// player sent, before PayFe's fees (after them for deposits from before 2027).
const DEPOSIT_SQL = "transaction_type = 'send' AND NULLIF(TRIM(gr_name), '') IS NOT NULL";

// Rewards earned = game credit that was completed plus birthday freeplay that was given.
// Requests still waiting, cancelled or rejected are not earned.
async function getHomeSummary(phone, gameRoomId, conn, { now = new Date() } = {}) {
  const month = monthStart(now);
  // processed_at and given_at are the database's own local time.
  const monthLocal = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';
  const [points, creditConfig, [[rewards]], [[deposits]], [lastRows]] = await Promise.all([
    getPointsSummary(phone, gameRoomId, conn),
    loadConfig(conn, gameRoomId),
    conn.query(
      `SELECT COALESCE(SUM(amount), 0) AS total,
              COALESCE(SUM(CASE WHEN received_at >= ${monthLocal} THEN amount ELSE 0 END), 0) AS this_month
       FROM (
         SELECT amount_dollars AS amount, processed_at AS received_at FROM game_credit_requests
         WHERE customer_phone = ? AND game_room_id = ? AND status = 'completed'
         UNION ALL
         SELECT amount, given_at FROM birthday_freeplay_grants
         WHERE customer_phone = ? AND game_room_id = ? AND status = 'given'
       ) received`,
      [month.utc, phone, gameRoomId, phone, gameRoomId],
    ),
    conn.query(
      // The player's current period, as for their tier.
      `SELECT period_volume AS amount, (
         SELECT COUNT(*) FROM transactions t WHERE t.phone = u.phone AND t.game_room_id = u.game_room_id
           AND t.transaction_datetime >= u.counting_from AND ${COUNTED_DEPOSIT_SQL}
       ) AS deposits FROM customer_usage u WHERE u.phone = ? AND u.game_room_id = ?`,
      [phone, gameRoomId],
    ),
    conn.query(
      `SELECT transaction_amount, transaction_status, transaction_datetime FROM transactions
       WHERE phone = ? AND game_room_id = ? AND ${DEPOSIT_SQL}
       ORDER BY transaction_datetime DESC, transaction_id DESC LIMIT 1`,
      [phone, gameRoomId],
    ),
  ]);
  const last = lastRows[0];
  return {
    points: points.available,
    pointsPerDollar: creditConfig.pointsPerDollar,
    claim: claimWindow(creditConfig.claimDay, now),
    rewards: { total: Number(rewards.total), thisMonth: Number(rewards.this_month) },
    periodDeposits: { amount: Number(deposits?.amount || 0), count: Number(deposits?.deposits || 0) },
    lastDeposit: last
      ? { amount: Number(last.transaction_amount), status: String(last.transaction_status || '').trim(), at: easternIso(last.transaction_datetime) }
      : null,
  };
}

module.exports = { getHomeSummary, monthStart };

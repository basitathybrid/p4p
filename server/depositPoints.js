// The bonus points on big deposits (100 to 500 points by tier) are gone: nothing gives them any
// more. What players earned with them stays in deposit_points and still counts in their balance;
// only a refund takes it back, called whenever a player's transactions changed.
const { COUNTED_DEPOSIT_SQL } = require('./tierPeriod');

async function takeBackDepositPoints(conn, phone, gameRoomId) {
  await conn.query(
    `UPDATE deposit_points SET points = 0 WHERE game_room_id = ? AND phone = ? AND points > 0 AND transaction_id NOT IN (
       SELECT transaction_id FROM transactions WHERE game_room_id = ? AND phone = ? AND ${COUNTED_DEPOSIT_SQL})`,
    [gameRoomId, phone, gameRoomId, phone],
  );
}

module.exports = { takeBackDepositPoints };

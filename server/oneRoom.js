// One phone number, one game room (Damian, 2027-01-02: "we need to stop that", after hearing that the same
// number can join several rooms). Asked wherever a player gets into a room: sign-up, Add Gameroom, the staff's
// scanner and the approval. Players who were in several rooms before keep them until the grandmaster has
// merged them by hand (doubleAccounts.js). A room that turned them down, or that they deleted, does not count;
// a frozen one does, since it can open again.
const PLAYER_TEXT = 'This phone number already has an account in another game room. One number can be in one game room only. Please write to your game room for help.';
const SCAN_TEXT = 'This player already has an account in another game room. One phone number can be in one game room only.';
const APPROVE_TEXT = 'This player is already approved in another game room, and one phone number can be in one game room only. Reject this request, or ask the grandmaster to move the player.';

async function playsElsewhere(conn, phone, gameRoomId, statuses = ['approved', 'pending_review']) {
  const [[row]] = await conn.query(
    'SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id <> ? AND status IN (?) AND left_at IS NULL LIMIT 1',
    [phone, gameRoomId, statuses],
  );
  return Boolean(row);
}

// Two requests for two rooms at the same moment wait for each other here.
const lockLogin = (conn, phone) => conn.query('SELECT phone FROM customers WHERE phone = ? FOR UPDATE', [phone]);

module.exports = { APPROVE_TEXT, PLAYER_TEXT, SCAN_TEXT, lockLogin, playsElsewhere };

const { NEEDS } = require('./accountNeeds');
const { writeAuditLog } = require('./auditLog');
const { notifySupervisors } = require('./notificationService');

// The game a player's own Mobile ID (sign-up, Player Details) belongs to.
const PROFILE_GAME = 'Golden Dragon';

const requestCode = (id) => `GA-${String(id).padStart(4, '0')}`;

const waitingFor = async (conn, phone, gameRoomId, game) => {
  const [rows] = await conn.query(
    "SELECT id FROM game_account_requests WHERE customer_phone = ? AND game_room_id = ? AND status = 'pending' AND game_name = ? LIMIT 1",
    [phone, gameRoomId, game],
  );
  return rows.length > 0;
};

// Saves a player's request for a game account and tells the room's staff, also those assigned to it. The caller holds the
// player's application row (`account`: name, email, phone) in its transaction.
async function openRequest(conn, { actor, phone, gameRoomId, account, request, messageId = null, atSignup = false }) {
  const needs = request.needs || [];
  const [{ insertId: id }] = await conn.query(
    `INSERT INTO game_account_requests (customer_phone, game_room_id, game_name, account_type, full_name, email, contact_phone, needs, player_note, chat_message_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [phone, gameRoomId, request.game, request.accountType, request.fullName ?? String(account.name || '').slice(0, 100), request.email ?? String(account.email || '').slice(0, 254),
      request.phone ?? account.phone, needs.join(',') || null, request.note || null, messageId],
  );
  const needed = needs.map((need) => NEEDS[need]).join(', ');
  await writeAuditLog(actor, 'game_account_requested', 'customer', phone, { request: requestCode(id), game: request.game, accountType: request.accountType, ...(needs.length ? { needs: needed } : {}) }, conn);
  const name = account.name || 'A player';
  await notifySupervisors({
    connection: conn,
    gameRoomId,
    title: 'New game account request',
    message: needs.length
      ? `${name}, ${request.game}: ${needed}.`
      : `${name} ${request.accountType === 'new' ? 'asked for a new' : 'needs help with an existing'} ${request.game} account${atSignup ? ' when signing up' : ''}.`,
    eventKey: `game-account:new:${id}`,
    actionUrl: `/supervisor/game-accounts?room=${gameRoomId}`,
    assigned: true,
    metadata: { kind: 'game_account', requestId: id, actionLabel: 'Open game account requests' },
  });
  return id;
}

// The Mobile ID the staff made becomes the player's own, unless they already have another one.
async function keepMobileId(conn, row, mobileId) {
  if (row.game_name !== PROFILE_GAME) return;
  await conn.query(
    `UPDATE applications SET player_mobile_id = ?
     WHERE phone = ? AND game_room_id = ? AND (TRIM(COALESCE(player_mobile_id, '')) = '' OR player_mobile_id = ?)`,
    [mobileId, row.customer_phone, row.game_room_id, row.login_id || ''],
  );
}

module.exports = { PROFILE_GAME, requestCode, waitingFor, openRequest, keepMobileId };

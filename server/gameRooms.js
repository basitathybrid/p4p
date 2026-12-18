const db = require('./db');

// Each client is a game room with its own staff, players and settings. Freeplay Kingz
// (game room ID 6326749) is room 1 and owns everything created before rooms existed.
const DEFAULT_GAME_ROOM_ID = 1;
const FREEPLAY_KINGZ_ROOM_CODE = '6326749';

function toRoomId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// The room a signed-in user works in. Every token signed from now on carries it; tokens
// signed before rooms existed have none, and those all belong to Freeplay Kingz.
function roomIdFromPayload(payload) {
  return toRoomId(payload?.gameRoomId) || DEFAULT_GAME_ROOM_ID;
}

function requestRoomId(req) {
  return toRoomId(req.gameRoomId) || roomIdFromPayload(req.user);
}

// SQL for the room of the player whose phone is `phoneSql` (a column or a placeholder).
// For code that has a phone but no signed-in request, such as uploads and timed jobs.
function playerRoomSql(phoneSql) {
  return `(SELECT room_app.game_room_id FROM applications room_app WHERE room_app.phone = ${phoneSql})`;
}

async function getPlayerRoomId(phone, conn = db) {
  const [rows] = await conn.query('SELECT game_room_id FROM applications WHERE phone = ? LIMIT 1', [phone]);
  return rows[0] ? toRoomId(rows[0].game_room_id) : null;
}

// True when the player with this phone belongs to the room. Staff routes that take a phone
// from the URL use it so a room's staff can never open another room's player.
async function isPlayerInRoom(phone, roomId, conn = db) {
  const [rows] = await conn.query(
    'SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1',
    [phone, roomId],
  );
  return Boolean(rows[0]);
}

module.exports = {
  DEFAULT_GAME_ROOM_ID,
  FREEPLAY_KINGZ_ROOM_CODE,
  roomIdFromPayload,
  requestRoomId,
  playerRoomSql,
  getPlayerRoomId,
  isPlayerInRoom,
};

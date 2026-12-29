const db = require('./db');
const { storedAreas } = require('./staffAccess');

// Each client is a game room with its own staff, players and settings. Freeplay Kingz
// (game room ID 6326749) is room 1 and owns everything created before rooms existed.
const DEFAULT_GAME_ROOM_ID = 1;
const FREEPLAY_KINGZ_ROOM_CODE = '6326749';
// Every game room ID is 7 digits (the client's gameRooms.js says the same).
const ROOM_CODE_PATTERN = /^\d{7}$/;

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

// A player can belong to several game rooms (one membership per room), so a phone alone
// never says which room: the room always comes from the sign-in or from the row itself.

// Every room this phone belongs to, with the membership's status, oldest first.
async function listMemberships(phone, conn = db) {
  const [rows] = await conn.query(
    `SELECT a.game_room_id, a.status, a.submitted_at, r.name, r.room_code
     FROM applications a JOIN game_rooms r ON r.id = a.game_room_id
     WHERE a.phone = ? AND r.is_active = 1 AND a.left_at IS NULL
     ORDER BY a.submitted_at, a.game_room_id`,
    [phone],
  );
  return rows.map((row) => ({
    gameRoomId: Number(row.game_room_id),
    name: row.name,
    roomCode: row.room_code,
    status: row.status,
  }));
}

// The active room with this game room ID (the number players type or get in a link).
async function findRoomByCode(code, conn = db) {
  const roomCode = String(code ?? '').replace(/\s+/g, '');
  if (!ROOM_CODE_PATTERN.test(roomCode)) return null;
  const [rows] = await conn.query(
    'SELECT id, room_code, name FROM game_rooms WHERE room_code = ? AND is_active = 1 LIMIT 1',
    [roomCode],
  );
  return rows[0] ? { id: Number(rows[0].id), roomCode: rows[0].room_code, name: rows[0].name } : null;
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

// A frozen room (is_active = 0) is closed for its players and staff. Only the platform owner,
// who can open every room, still gets in.
const ROOM_OPEN_SQL = 'EXISTS (SELECT 1 FROM game_rooms room WHERE room.id = game_room_id AND room.is_active = 1)';
const FROZEN_MESSAGE = 'This game room is closed for now.';

async function isRoomFrozen(roomId, conn = db) {
  const [rows] = await conn.query('SELECT is_active FROM game_rooms WHERE id = ?', [roomId]);
  return Boolean(rows[0]) && !Number(rows[0].is_active);
}

// When a player last deleted this room from their list (roomExit.js), long ago for everyone else:
// what they earned until then no longer counts. `clock` is the column's own clock: left_at (the
// database's), left_at_utc or left_at_eastern. `phone` and `room` are columns of the outer query.
const leftSql = (clock, phone, room) => `COALESCE((SELECT room_exit.${clock} FROM player_room_exits room_exit
  WHERE room_exit.phone = ${phone} AND room_exit.game_room_id = ${room}), '1000-01-01')`;

// True when the player is a current member of the room: approved, or waiting for approval.
// A player the room turned down is no longer a member, so an old sign-in opens nothing there.
// The player's status in the room ('approved', or 'pending_review' while the staff check them),
// or false for someone who is not in it.
async function isActiveMember(phone, roomId, conn = db) {
  const [rows] = await conn.query(
    `SELECT status FROM applications WHERE phone = ? AND game_room_id = ? AND status <> 'rejected' AND ${ROOM_OPEN_SQL} LIMIT 1`,
    [phone, roomId],
  );
  return rows[0]?.status || false;
}

// A staff sign-in (supervisor or basic user) opens its room only while the account is still on
// and still belongs to that room.
// Takes the room: the platform owner works in any room that exists.
const OWNER_IN_ROOM_SQL = 'is_platform_owner = 1 AND EXISTS (SELECT 1 FROM game_rooms any_room WHERE any_room.id = ?)';
const STAFF_TABLES = { supervisor: 'supervisors', basic: 'basic_users' };
// False, true, 'messenger' for a staff account that may only use the messenger, or the list of areas
// a basic user may open (staffAccess.js; see requireAuth).
async function isActiveStaff(role, id, roomId, conn = db) {
  const table = STAFF_TABLES[role];
  if (!table) return false;
  const [rows] = await conn.query(
    `SELECT ${role === 'basic' ? 'messenger_only, access_areas, ' : ''}1 AS found FROM ${table} WHERE id = ? AND is_active = 1
       AND ((game_room_id = ? AND ${ROOM_OPEN_SQL})${role === 'supervisor' ? ` OR (${OWNER_IN_ROOM_SQL})` : ''}) LIMIT 1`,
    role === 'supervisor' ? [id, roomId, roomId] : [id, roomId],
  );
  if (!rows[0]) return false;
  return Number(rows[0].messenger_only) ? 'messenger' : storedAreas(rows[0]) || true;
}

module.exports = {
  DEFAULT_GAME_ROOM_ID,
  FREEPLAY_KINGZ_ROOM_CODE,
  ROOM_CODE_PATTERN,
  roomIdFromPayload,
  requestRoomId,
  toRoomId,
  listMemberships,
  isActiveStaff,
  findRoomByCode,
  isPlayerInRoom,
  isActiveMember,
  isRoomFrozen,
  OWNER_IN_ROOM_SQL,
  leftSql,
  FROZEN_MESSAGE,
};

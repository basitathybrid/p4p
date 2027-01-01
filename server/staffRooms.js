// Game Credit, Members Approval, Game Accounts and the messenger can show more than one game room: a grandmaster sees all of them, one by
// one or together; a supervisor their own and those a grandmaster assigned them (supervisor_rooms); a basic
// user only their own. The page names the room in the address (?room=3 or ?room=all) and this file decides,
// on every request, whether that person may see it. In an assigned room even a master is an ordinary supervisor.
const db = require('./db');
const { requestRoomId, toRoomId } = require('./gameRooms');
const { featureOnSql, isOwnerRequest } = require('./roomFeatures');

const STAFF = new Set(['supervisor', 'basic']);

// The rooms this staff member may see on a page of `feature` (null: a page every room has): { id, name, live }. Their own room is always there.
async function staffRooms(req, feature) {
  const own = requestRoomId(req);
  const owner = await isOwnerRequest(req);
  const open = feature ? featureOnSql('room.id', feature) : 'room.is_active = 1';
  const more = owner ? open
    : `room.id IN (SELECT game_room_id FROM supervisor_rooms WHERE supervisor_id = ?) AND ${open}`;
  const alone = !owner && req.user.role !== 'supervisor';
  const [rows] = await db.query(
    `SELECT room.id, room.name, room.is_active FROM game_rooms room WHERE room.id = ?${alone ? '' : ` OR (${more})`} ORDER BY room.id`,
    owner || alone ? [own] : [own, req.user.id],
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name, live: Boolean(Number(row.is_active)) }));
}

// Goes after the sign-in check. With a room in the address the request works in that room from here on, also
// in the audit log; req.roomIds are the rooms a list may show. Players and visitors are not touched.
const chosenRoom = (feature) => async (req, res, next) => {
  const asked = req.query.room;
  if (asked === undefined || !STAFF.has(req.user?.role)) return next();
  try {
    const own = requestRoomId(req);
    if (asked === 'all') {
      req.roomIds = (await staffRooms(req, feature)).map((room) => room.id);
      return next();
    }
    const id = toRoomId(asked);
    if (id === own) return next();
    if (!id || !(await staffRooms(req, feature)).some((room) => room.id === id)) {
      return res.status(403).json({ success: false, code: 'OTHER_ROOM', message: 'You can only open your own game room.' });
    }
    req.gameRoomId = id;
    req.user = { ...req.user, gameRoomId: id };
    return next();
  } catch (error) {
    console.error('choose game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to open this game room.' });
  }
};

const roomIdsOf = (req) => req.roomIds || [requestRoomId(req)];

// What the person is called on these pages.
async function staffTitle(req) {
  if (req.user.role === 'basic') return 'Basic User';
  if (await isOwnerRequest(req)) return 'Grandmaster';
  // Loaded when it is needed: homeBanners.js itself needs the chat's file, which needs this one.
  return await require('./homeBanners').isMasterSupervisor(req.user.id, requestRoomId(req)) ? 'Supervisor / Master' : 'CK Manager';
}

// Pure: what somebody typed as words for LIKE, so % and _ are only letters. All of them must be found.
function searchWords(text) {
  return String(text ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80)
    .split(/\s+/).filter(Boolean).slice(0, 6).map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
}
// "(212) 555-0161" also finds 12125550161.
function searchDigits(text) {
  const typed = String(text ?? '').trim();
  const digits = typed.replace(/\D/g, '');
  return digits.length >= 3 && /^[\d\s()+.-]+$/.test(typed) ? `%${digits}%` : null;
}

module.exports = { staffRooms, chosenRoom, roomIdsOf, staffTitle, searchWords, searchDigits };

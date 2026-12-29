// "Sign up as a gameroom" on the home page. The owner of a gameroom sends a request; nothing opens
// by itself. The platform owner approves it, which creates the room exactly like "Add a game room"
// (createRoom) and gives the private link with which the new master chooses a password, or rejects it.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { createRoom, readNewRoom, requirePlatformOwner } = require('./roomFeatures');
const { notifyPlatformOwner } = require('./notificationService');
const { isValidUsPhone, normalizePhone } = require('./signupService');
const { toRoomId } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

const NOTE_MAX = 500;
// Anyone can send this form, so a script must not be able to fill the list or the owner's phone.
const PER_HOUR = 20;
const PER_PHONE_A_DAY = 3;
const HISTORY = 20;

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const text = (value) => (typeof value === 'string' ? value : '');

// The form's values as they are kept, or { problem } in words for the page. Whatever passes here
// can also be approved: the same rules as for a room that the platform owner adds.
function readRequest(body) {
  const phone = text(body?.phone).replace(/[\s().-]/g, '');
  const note = text(body?.note).replace(/\s+/g, ' ').trim();
  const room = readNewRoom({
    name: text(body?.roomName), roomCode: text(body?.roomCode), masterName: text(body?.ownerName), masterEmail: text(body?.email),
    masterUsername: 'not-chosen-yet',
  });
  if (!text(body?.ownerName).trim()) return { problem: 'Enter your name.' };
  if (room.error) return { problem: room.error };
  if (!isValidUsPhone(phone)) return { problem: 'Enter a valid US phone number.' };
  if (note.length > NOTE_MAX) return { problem: `The note can have up to ${NOTE_MAX} characters.` };
  return { ownerName: room.masterName, roomName: room.name, roomCode: room.roomCode, phone: normalizePhone(phone), email: room.masterEmail, note };
}

const publicRouter = express.Router();
publicRouter.post('/', express.json({ limit: '4kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  // A box that people cannot see: only a script fills it in.
  if (req.body?.website) return res.status(201).json({ success: true });
  const request = readRequest(req.body);
  if (request.problem) return problem(res, 400, 'VALIDATION_ERROR', request.problem);
  let conn;
  try {
    const [[room]] = await db.query('SELECT 1 AS taken FROM game_rooms WHERE room_code = ?', [request.roomCode]);
    if (room) return problem(res, 409, 'ROOM_CODE_TAKEN', 'This Gameroom ID is already on Play4Perks. Check the number, or sign up as a player.');
    const [[sent]] = await db.query(
      `SELECT COUNT(CASE WHEN created_at > NOW() - INTERVAL 1 HOUR THEN 1 END) AS lately, COUNT(CASE WHEN phone = ? THEN 1 END) AS mine
       FROM gameroom_requests WHERE created_at > NOW() - INTERVAL 1 DAY`,
      [request.phone],
    );
    if (Number(sent.lately) >= PER_HOUR || Number(sent.mine) >= PER_PHONE_A_DAY) return problem(res, 429, 'TOO_MANY', 'We cannot take more requests right now. Please try again later.');
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [saved] = await conn.query(
      'INSERT INTO gameroom_requests (owner_name, room_name, room_code, phone, email, note) VALUES (?, ?, ?, ?, ?, ?)',
      [request.ownerName, request.roomName, request.roomCode, request.phone, request.email, request.note],
    );
    await notifyPlatformOwner({
      connection: conn,
      title: 'New gameroom request',
      message: `${request.roomName} (ID ${request.roomCode}) wants to join Play4Perks.`,
      eventKey: `gameroom-request:new:${saved.insertId}`,
      actionUrl: '/supervisor/features',
      metadata: { kind: 'gameroom_request', requestId: saved.insertId, actionLabel: 'Open the request' },
    });
    await conn.commit();
    return res.status(201).json({ success: true });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    if (error.code === 'ER_DUP_ENTRY') return problem(res, 409, 'ALREADY_SENT', 'We already have a request from this phone number. We will contact you soon.');
    console.error('send gameroom request failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'We could not send your request. Please try again.');
  } finally {
    conn?.release();
  }
});

// ---------- The platform owner's list ----------

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

const mapRequest = (row) => ({
  id: Number(row.id), ownerName: row.owner_name, roomName: row.room_name, roomCode: row.room_code, phone: row.phone, email: row.email,
  note: row.note, status: row.status, at: Number(row.at) * 1000, decidedBy: row.decided_by, decidedAt: row.decided ? Number(row.decided) * 1000 : null,
});
const SELECT = 'SELECT *, UNIX_TIMESTAMP(created_at) AS at, UNIX_TIMESTAMP(decided_at) AS decided FROM gameroom_requests';

router.get('/', async (req, res) => {
  try {
    const [[waiting], [answered]] = await Promise.all([
      db.query(`${SELECT} WHERE status = 'pending' ORDER BY id LIMIT 200`),
      db.query(`${SELECT} WHERE status <> 'pending' ORDER BY decided_at DESC, id DESC LIMIT ${HISTORY}`),
    ]);
    return res.json({ success: true, waiting: waiting.map(mapRequest), answered: answered.map(mapRequest) });
  } catch (error) {
    console.error('list gameroom requests failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to load the gameroom requests.');
  }
});

// Locks the request, so two taps or two people cannot answer it twice.
const decide = (status, work) => async (req, res) => {
  const id = toRoomId(req.params.id);
  const by = req.user.name || req.user.username || 'Platform owner';
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[request]] = id ? await conn.query('SELECT * FROM gameroom_requests WHERE id = ? FOR UPDATE', [id]) : [[]];
    let result = {};
    if (!request) result = { refused: [404, 'NOT_FOUND', 'Request not found.'] };
    else if (request.status !== 'pending') result = { refused: [409, 'ALREADY_ANSWERED', `This request was already ${request.status}.`] };
    else result = await work(conn, req, request);
    if (result.refused) {
      await conn.rollback();
      return problem(res, ...result.refused);
    }
    await conn.query('UPDATE gameroom_requests SET status = ?, created_room_id = ?, decided_by = ?, decided_at = NOW() WHERE id = ?', [status, result.room?.id || null, by, id]);
    await writeAuditLog(req.user, `gameroom_request_${status}`, 'gameroom_request', id, { room: request.room_name, roomCode: request.room_code }, conn);
    await conn.commit();
    return res.json({ success: true, ...result });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('answer gameroom request failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to save your answer. Please try again.');
  } finally {
    conn?.release();
  }
};

// The username is chosen here. The email can be corrected: it may belong to another staff account.
router.post('/:id/approve', express.json({ limit: '2kb' }), decide('approved', async (conn, req, request) => {
  const room = readNewRoom({
    name: request.room_name, roomCode: request.room_code, masterName: request.owner_name,
    masterUsername: req.body?.username, masterEmail: req.body?.email || request.email,
  });
  if (room.error) return { refused: [400, 'VALIDATION_ERROR', room.error] };
  return createRoom(conn, req.user, room);
}));

router.post('/:id/reject', decide('rejected', async () => ({})));

module.exports = { publicRouter, router, readRequest };

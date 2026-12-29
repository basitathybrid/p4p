// "Request a Feature": the master account of a game room writes what the room needs. The platform
// owner sees the requests of every room and answers each with Planned, Done or Not now; the master
// accounts of that room hear about it under the bell.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requireMaster } = require('./masterOnly');
const { isPlatformOwner, requirePlatformOwner } = require('./roomFeatures');
const { createNotification, notifyPlatformOwner } = require('./notificationService');
const { requestRoomId, toRoomId } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

const TITLE_MAX = 80;
const DETAILS_MAX = 1000;
const OPEN_MAX = 20; // unanswered requests of one room
const ANSWERS = { planned: 'Planned', done: 'Done', not_now: 'Not now' };

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const text = (value) => (typeof value === 'string' ? value.trim() : '');

function readFeature(body) {
  const title = text(body?.title).replace(/\s+/g, ' ');
  const details = text(body?.details).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  if (!title) return { problem: 'Write a short title.' };
  if (title.length > TITLE_MAX) return { problem: `The title can have up to ${TITLE_MAX} characters.` };
  if (!details) return { problem: 'Write what you need.' };
  if (details.length > DETAILS_MAX) return { problem: `The text can have up to ${DETAILS_MAX} characters.` };
  if (!/^[\w-]{16,64}$/.test(text(body?.requestKey))) return { problem: 'Please open this page again.' };
  return { title, details, requestKey: text(body.requestKey) };
}

const router = express.Router();
router.use(requireSupervisorAuth, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

// The platform owner gets every room's requests, unanswered ones first; a master only their own room's.
router.get('/', requireMaster, async (req, res) => {
  try {
    const owner = await isPlatformOwner(req.user.id);
    const [rows] = await db.query(
      `SELECT f.id, f.title, f.details, f.status, f.requested_by AS requestedBy, UNIX_TIMESTAMP(f.created_at) AS at, room.name AS room
       FROM feature_requests f JOIN game_rooms room ON room.id = f.game_room_id
       ${owner ? '' : 'WHERE f.game_room_id = ?'} ORDER BY f.status = 'new' DESC, f.id DESC LIMIT 200`,
      owner ? [] : [requestRoomId(req)],
    );
    return res.json({
      success: true, owner, titleMax: TITLE_MAX, detailsMax: DETAILS_MAX,
      requests: rows.map((row) => ({ ...row, id: Number(row.id), at: Number(row.at) * 1000 })),
    });
  } catch (error) {
    console.error('list feature requests failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to load the requests.');
  }
});

router.post('/', express.json({ limit: '8kb' }), requireMaster, async (req, res) => {
  const feature = readFeature(req.body);
  if (feature.problem) return problem(res, 400, 'VALIDATION_ERROR', feature.problem);
  const roomId = requestRoomId(req);
  const by = req.user.name || req.user.username || 'Master';
  let conn;
  try {
    if (await isPlatformOwner(req.user.id)) return problem(res, 409, 'OWNER', 'Requests come to you. You do not need to send one.');
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[room]] = await conn.query('SELECT name FROM game_rooms WHERE id = ? FOR UPDATE', [roomId]);
    const [[sent]] = await conn.query("SELECT COUNT(*) AS open, SUM(request_key = ?) AS again FROM feature_requests WHERE game_room_id = ? AND (status = 'new' OR request_key = ?)", [feature.requestKey, roomId, feature.requestKey]);
    // The same press twice: it is already there.
    if (Number(sent.again)) {
      await conn.rollback();
      return res.json({ success: true });
    }
    if (Number(sent.open) >= OPEN_MAX) {
      await conn.rollback();
      return problem(res, 429, 'TOO_MANY', `You already have ${OPEN_MAX} requests without an answer. Please wait for those first.`);
    }
    const [saved] = await conn.query('INSERT INTO feature_requests (game_room_id, request_key, title, details, requested_by) VALUES (?, ?, ?, ?, ?)', [roomId, feature.requestKey, feature.title, feature.details, by]);
    await notifyPlatformOwner({
      connection: conn,
      title: 'New feature request',
      message: `${room.name}: ${feature.title}`,
      eventKey: `feature-request:new:${saved.insertId}`,
      actionUrl: '/supervisor/feature-requests',
      metadata: { kind: 'feature_request', requestId: saved.insertId, actionLabel: 'Open the request' },
    });
    await writeAuditLog(req.user, 'feature_requested', 'feature_request', saved.insertId, { title: feature.title }, conn);
    await conn.commit();
    return res.status(201).json({ success: true });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('send feature request failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'We could not send your request. Please try again.');
  } finally {
    conn?.release();
  }
});

router.put('/:id', requirePlatformOwner, express.json({ limit: '1kb' }), async (req, res) => {
  const id = toRoomId(req.params.id);
  const status = text(req.body?.status);
  if (!Object.hasOwn(ANSWERS, status)) return problem(res, 400, 'VALIDATION_ERROR', 'Choose Planned, Done or Not now.');
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[request]] = id ? await conn.query('SELECT game_room_id, title, status FROM feature_requests WHERE id = ? FOR UPDATE', [id]) : [[]];
    if (!request) {
      await conn.rollback();
      return problem(res, 404, 'NOT_FOUND', 'Request not found.');
    }
    if (request.status !== status) {
      await conn.query('UPDATE feature_requests SET status = ?, answered_at = NOW() WHERE id = ?', [status, id]);
      const [masters] = await conn.query('SELECT id FROM supervisors WHERE game_room_id = ? AND is_active = 1 AND is_master = 1 AND is_platform_owner = 0', [request.game_room_id]);
      for (const master of masters) {
        await createNotification({
          connection: conn, recipientRole: 'supervisor', recipientId: master.id, gameRoomId: request.game_room_id,
          title: `Your feature request: ${ANSWERS[status]}`, message: request.title,
          eventKey: `feature-request:${id}:answer:${Date.now()}`, actionUrl: '/supervisor/feature-requests',
          metadata: { kind: 'feature_answer', actionLabel: 'See your requests' },
        });
      }
      await writeAuditLog(req.user, 'feature_request_answered', 'feature_request', id, { title: request.title, answer: ANSWERS[status] }, conn);
    }
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('answer feature request failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to save your answer. Please try again.');
  } finally {
    conn?.release();
  }
});

module.exports = { router, readFeature };

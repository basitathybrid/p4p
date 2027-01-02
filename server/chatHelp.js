// "Ask a manager": a basic user (a VA) who is stuck in a chat calls the supervisors of the game room.
// They get an alert that opens this very chat. Whoever helps finishes it with a short report: what the
// problem was and what was done. The reports go to the room's master account and the grandmasters, to
// read for training (Damian, 2026-12-30). Players never see any of this.
const express = require('express');
const db = require('./db');
const { isOwnerRequest } = require('./roomFeatures');
const { roomIdsOf, staffRooms } = require('./staffRooms');
const { notifySupervisors } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { addExplanations, forOwner, COLUMNS: EXPLAIN_COLUMNS } = require('./reportExplanations');

// Loaded when it is needed: masterOnly.js itself needs the chat's file.
const requireMaster = (req, res, next) => require('./masterOnly').requireMaster(req, res, next);

const NOTE_MAX = 300;
const REPORT_MIN = 10;
const REPORT_MAX = 1000;
const PAGE = 50;

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const clean = (value) => (typeof value === 'string' ? value.trim().replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n') : '');
const nameOf = (user) => String(user.name || user.username || 'Staff').slice(0, 255);
const conversationOf = (row) => (row.sessionId ? `anon:${row.sessionId}` : row.phone);
const ms = (seconds) => (seconds == null ? null : Number(seconds) * 1000);

// Pure: the two parts of a report, or what is still missing.
function readReport(body) {
  const issue = clean(body?.issue);
  const actions = clean(body?.actions);
  if (issue.length < REPORT_MIN) return { problem: 'Write a few words about the problem.' };
  if (actions.length < REPORT_MIN) return { problem: 'Write a few words about what you did.' };
  if (issue.length > REPORT_MAX || actions.length > REPORT_MAX) return { problem: `Each part can have up to ${REPORT_MAX} characters.` };
  return { issue, actions };
}

// The open call of one chat, for the staff's side of it.
async function openHelp({ phone = null, sessionId = null, roomId }) {
  const [[row]] = await db.query(
    `SELECT id, asked_by_id AS askedById, asked_by_name AS askedBy, note, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS secondsAgo FROM chat_help_requests
     WHERE game_room_id = ? AND customer_phone <=> ? AND anonymous_session_id <=> ? AND status = 'open' ORDER BY id DESC LIMIT 1`,
    [roomId, phone, sessionId],
  );
  return row || null;
}

const forStaff = (row, user) => (row ? {
  id: Number(row.id), askedBy: row.askedBy, note: row.note, secondsAgo: Math.max(0, Number(row.secondsAgo)),
  mine: user.role === 'basic' && Number(row.askedById) === Number(user.id),
} : null);

// The chats of these rooms where a manager is needed now, as "room:conversation".
async function chatsNeedingHelp(roomIds) {
  const [rows] = await db.query("SELECT game_room_id AS roomId, customer_phone AS phone, anonymous_session_id AS sessionId FROM chat_help_requests WHERE game_room_id IN (?) AND status = 'open'", [roomIds]);
  return new Set(rows.map((row) => `${row.roomId}:${conversationOf(row)}`));
}

// Masters of the room and the grandmasters.
async function tellMasters({ connection, gameRoomId, helpId, by }) {
  await connection.query(
    `INSERT INTO notifications (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'supervisor', CAST(id AS CHAR), 'New incident report', ?, 'info', ?, ?, ?, ?
     FROM supervisors WHERE is_active = 1 AND ((game_room_id = ? AND is_master = 1) OR is_platform_owner = 1)`,
    [`${by} helped in a chat and wrote what happened.`, `chat-help:report:${helpId}`, `/supervisor/incident-reports?report=${helpId}`,
      JSON.stringify({ kind: 'incident_report', helpId, actionLabel: 'Read the report' }), gameRoomId, gameRoomId],
  );
}

// Inside the chat's own router, after its sign-in checks. `changed(req)` refreshes open chats.
function addChatHelp(router, { authorizeConversation, changed }) {
  const json = express.json({ limit: '12kb' });
  addExplanations(router);
  const chatOf = (req) => ({ phone: req.chatPhone || null, sessionId: req.chatSessionId || null, roomId: req.chatRoomId });

  router.post('/conversations/:phone/help', authorizeConversation, json, async (req, res) => {
    if (req.user.role !== 'basic') return problem(res, 403, 'FORBIDDEN', 'Only basic users ask a manager.');
    const note = clean(req.body?.note);
    if (note.length > NOTE_MAX) return problem(res, 400, 'VALIDATION_ERROR', `The note can have up to ${NOTE_MAX} characters.`);
    const chat = chatOf(req);
    let connection;
    try {
      let playerName = req.chatCustomer?.name || null;
      if (chat.sessionId) {
        const [[visitor]] = await db.query("SELECT JSON_UNQUOTE(JSON_EXTRACT(prechat_details, '$.facebookName')) AS name FROM support_messages WHERE anonymous_session_id = ? AND prechat_details IS NOT NULL ORDER BY id LIMIT 1", [chat.sessionId]);
        playerName = visitor?.name || 'Anonymous visitor';
      }
      connection = await db.getConnection();
      await connection.beginTransaction();
      // open_mark is unique while the call is open: two presses, or two VAs in one chat, make one call.
      const [made] = await connection.query(
        `INSERT IGNORE INTO chat_help_requests (game_room_id, customer_phone, anonymous_session_id, player_name, asked_by_id, asked_by_name, note, open_mark)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [chat.roomId, chat.phone, chat.sessionId, playerName, Number(req.user.id), nameOf(req.user), note || null, `${chat.roomId}:${chat.sessionId || chat.phone}`],
      );
      if (made.affectedRows) {
        await notifySupervisors({
          connection, gameRoomId: chat.roomId, title: 'A manager is needed in the chat',
          message: `${nameOf(req.user)} needs help with a player.${note ? ` “${note}”` : ''}`,
          eventKey: `chat-help:new:${made.insertId}`, assigned: true, actionUrl: `/supervisor/chat?help=${made.insertId}`,
          metadata: { kind: 'chat_help', helpId: made.insertId, actionLabel: 'Open the chat' },
        });
      }
      await connection.commit();
      changed(req);
      return res.status(made.affectedRows ? 201 : 200).json({ success: true, help: forStaff(await openHelp(chat), req.user) });
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error('ask a manager failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to call a manager. Please try again.');
    } finally {
      connection?.release();
    }
  });

  // The one who asked has solved it: no report is needed, but the call stays in the list.
  router.post('/conversations/:phone/help/cancel', authorizeConversation, async (req, res) => {
    if (req.user.role !== 'basic') return problem(res, 403, 'FORBIDDEN', 'Only the person who asked can take it back.');
    const chat = chatOf(req);
    try {
      const [done] = await db.query(
        `UPDATE chat_help_requests SET status = 'cancelled', finished_at = NOW(), open_mark = NULL
         WHERE game_room_id = ? AND customer_phone <=> ? AND anonymous_session_id <=> ? AND status = 'open' AND asked_by_id = ?`,
        [chat.roomId, chat.phone, chat.sessionId, Number(req.user.id)],
      );
      changed(req);
      if (!done.affectedRows) return problem(res, 409, 'NOT_OPEN', 'This was already finished, or someone else asked.');
      return res.json({ success: true });
    } catch (error) {
      console.error('take back a manager call failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
    }
  });

  // Finished only together with the report. A call that was taken back can still get one: the manager
  // may have been writing it, or helped all the same.
  router.post('/help/:id/report', json, async (req, res) => {
    if (req.user.role !== 'supervisor') return problem(res, 403, 'FORBIDDEN', 'Only supervisors write the report.');
    const report = readReport(req.body);
    if (report.problem) return problem(res, 400, 'VALIDATION_ERROR', report.problem);
    const id = Number(req.params.id) || 0;
    const roomId = requestRoomId(req);
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const [[help]] = await connection.query('SELECT customer_phone AS phone, anonymous_session_id AS sessionId, status, finished_by_name AS finishedBy FROM chat_help_requests WHERE id = ? AND game_room_id = ? FOR UPDATE', [id, roomId]);
      if (!help || help.status === 'done') {
        await connection.rollback();
        if (!help) return problem(res, 404, 'NOT_FOUND', 'This call for help was not found.');
        return problem(res, 409, 'NOT_OPEN', `${help.finishedBy || 'Someone else'} already finished this one.`);
      }
      await connection.query(
        `UPDATE chat_help_requests SET status = 'done', issue = ?, actions = ?, finished_by_id = ?, finished_by_name = ?, finished_at = NOW(), open_mark = NULL WHERE id = ?`,
        [report.issue, report.actions, Number(req.user.id), nameOf(req.user), id],
      );
      await tellMasters({ connection, gameRoomId: roomId, helpId: id, by: nameOf(req.user) });
      await connection.commit();
      changed({ chatPhone: help.phone, chatSessionId: help.sessionId, chatRoomId: roomId });
      return res.json({ success: true });
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error('save incident report failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to save the report. Please try again.');
    } finally {
      connection?.release();
    }
  });

  // Everything basic users have sent on to a manager and nobody has finished yet, the longest wait first,
  // by game room: one place for a supervisor who helps in several (Damian, 2026-12-31).
  router.get('/help', async (req, res) => {
    if (req.user.role !== 'supervisor') return problem(res, 403, 'FORBIDDEN', 'Access denied.');
    try {
      const [rows] = await db.query(
        `SELECT h.id, h.game_room_id AS roomId, room.name AS roomName, h.customer_phone AS phone, h.anonymous_session_id AS sessionId, h.player_name AS name,
           h.asked_by_name AS askedBy, h.note, TIMESTAMPDIFF(SECOND, h.created_at, NOW()) AS secondsAgo
         FROM chat_help_requests h JOIN game_rooms room ON room.id = h.game_room_id
         WHERE h.game_room_id IN (?) AND h.status = 'open' ORDER BY h.game_room_id, h.id LIMIT 200`,
        [roomIdsOf(req)],
      );
      const rooms = new Map();
      for (const row of rows) {
        const id = Number(row.roomId);
        if (!rooms.has(id)) rooms.set(id, { id, name: row.roomName, calls: [] });
        rooms.get(id).calls.push({ id: Number(row.id), conversation: conversationOf(row), name: row.name, askedBy: row.askedBy, note: row.note, secondsAgo: Math.max(0, Number(row.secondsAgo) || 0) });
      }
      return res.json({ success: true, total: rows.length, rooms: [...rooms.values()] });
    } catch (error) {
      console.error('list open calls failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to load the messages sent to you.');
    }
  });

  // An alert names the call, not the player: this tells which chat to open, and how the call ended.
  router.get('/help/:id', async (req, res) => {
    if (req.user.role !== 'supervisor') return problem(res, 403, 'FORBIDDEN', 'Access denied.');
    try {
      const [[row]] = await db.query(
        `SELECT h.customer_phone AS phone, h.anonymous_session_id AS sessionId, h.player_name AS name, h.status, h.finished_by_name AS finishedBy, h.game_room_id AS roomId
         FROM chat_help_requests h WHERE h.id = ?`,
        [Number(req.params.id) || 0],
      );
      if (!row || !(await staffRooms(req, 'support_chat')).some((room) => room.id === Number(row.roomId))) return problem(res, 404, 'NOT_FOUND', 'This chat was not found.');
      // They may hear from more than one room; the page opens the chat in the room it belongs to.
      return res.json({ success: true, conversation: conversationOf(row), roomId: Number(row.roomId), name: row.name, status: row.status, finishedBy: row.finishedBy });
    } catch (error) {
      console.error('find the chat of a call failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to open the chat.');
    }
  });

  // For the room's master; a grandmaster reads every room's.
  router.get('/incident-reports', requireMaster, async (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const staff = clean(req.query.staff).slice(0, 255);
    try {
      const owner = await isOwnerRequest(req);
      const roomId = requestRoomId(req);
      const room = owner ? ['1 = 1', []] : ['h.game_room_id = ?', [roomId]];
      const [[rows], [people]] = await Promise.all([
        db.query(
          `SELECT h.id, h.player_name AS player, h.asked_by_name AS askedBy, h.note, h.status, h.issue, h.actions, h.finished_by_name AS finishedBy,
             UNIX_TIMESTAMP(h.created_at) AS askedAt, UNIX_TIMESTAMP(h.finished_at) AS finishedAt, h.game_room_id AS roomId, room.name AS room${owner ? `, ${EXPLAIN_COLUMNS}` : ''}
           FROM chat_help_requests h JOIN game_rooms room ON room.id = h.game_room_id
           WHERE ${room[0]} AND h.id < ?${staff ? ' AND h.asked_by_name = ?' : ''} ORDER BY h.id DESC LIMIT ${PAGE + 1}`,
          [...room[1], before, ...(staff ? [staff] : [])],
        ),
        db.query(`SELECT h.asked_by_name AS name, COUNT(*) AS calls FROM chat_help_requests h WHERE ${room[0]} GROUP BY h.asked_by_name ORDER BY calls DESC, name LIMIT 100`, room[1]),
      ]);
      return res.json({
        success: true, owner, hasMore: rows.length > PAGE,
        people: people.map((person) => ({ name: person.name, calls: Number(person.calls) })),
        reports: rows.slice(0, PAGE).map((row) => ({
          id: Number(row.id), player: row.player, askedBy: row.askedBy, note: row.note, status: row.status, issue: row.issue, actions: row.actions, finishedBy: row.finishedBy,
          room: row.room, askedAt: ms(row.askedAt), finishedAt: ms(row.finishedAt), here: Number(row.roomId) === roomId,
          // Asking why a case took long is between the grandmaster and the supervisor.
          ...(owner ? forOwner(row, req.user.id) : {}),
        })),
      });
    } catch (error) {
      console.error('list incident reports failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to load the reports.');
    }
  });
}

module.exports = { addChatHelp, openHelp, forStaff, chatsNeedingHelp, readReport };

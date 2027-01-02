const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification } = require('./notificationService');
const { requestCode, waitingFor, openRequest, keepMobileId } = require('./accountRequests');
const { requestRoomId } = require('./gameRooms');
const { GAMES } = require('./gameCredit');
const { lock, unlock } = require('./gameLoginVault');
const { NEEDS, NOTE_MAX, readNeeds } = require('./accountNeeds');
const { chatChanged } = require('./supportChat');
const requestHours = require('./requestHours');
const { chosenRoom, roomIdsOf, searchDigits, searchWords, staffRooms, staffTitle } = require('./staffRooms');

// "Need an account for your favorite game? Ask here": players ask the staff to open a game
// account for them, or to add or recover one they have. The staff do it by hand in the game, then
// approve it with the Mobile ID and password, which then show on the player's dashboard. A player still
// waiting for approval in the game room may ask too (Damian, 2026-12-28); one turned down may not.
const ACCOUNT_TYPES = ['new', 'existing'];
const FILTERS = {
  pending: "r.status = 'pending'",
  completed: "r.status = 'completed'",
  rejected: "r.status = 'rejected'",
  all: '1 = 1',
};

const router = express.Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const invalid = (res, message) => res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message });

function failed(res, what, error) {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
}

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// One line of plain text. Empty or too long gives null.
function cleanLine(value, maxLength) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text && text.length <= maxLength ? text : null;
}

// What the player typed, checked: { request } or { problem }.
function readRequest(body) {
  const game = GAMES.find((name) => name === body?.game);
  if (!game) return { problem: 'Choose a game.' };
  if (!ACCOUNT_TYPES.includes(body?.accountType)) return { problem: 'Choose a new or an existing account.' };
  const fullName = cleanLine(body?.fullName, 100);
  if (!fullName || fullName.length < 2) return { problem: 'Enter your full name.' };
  const email = cleanLine(body?.email, 254);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { problem: 'Enter a valid email address.' };
  const phone = cleanLine(body?.phone, 30);
  const digits = (phone || '').replace(/\D/g, '');
  if (!phone || !/^[+\d\s().-]+$/.test(phone) || digits.length < 10 || digits.length > 15) return { problem: 'Enter a valid phone number, with the area code.' };
  return { request: { game, accountType: body.accountType, fullName, email, phone } };
}

// The form the staff sent in the chat, as the player filled it in: { answer } or { problem }.
// The name, email and phone number are those of their account.
function readChatForm(body) {
  const game = GAMES.find((name) => name === body?.game);
  if (!game) return { problem: 'Choose a game.' };
  const needs = Object.keys(NEEDS).filter((need) => Array.isArray(body?.needs) && body.needs.includes(need));
  if (!needs.length) return { problem: 'Tick what you need.' };
  const typed = needs.includes('other') ? String(body?.note ?? '').trim() : '';
  const note = cleanLine(typed, NOTE_MAX);
  if (needs.includes('other') && !note) return { problem: typed ? `Your note can be up to ${NOTE_MAX} characters.` : 'Write what you need.' };
  return { answer: { game, needs, note, accountType: needs.includes('new_account') ? 'new' : 'existing' } };
}

// The login the staff typed, checked: { login } or { problem }.
function readLogin(body) {
  const mobileId = cleanLine(body?.mobileId, 64);
  if (!mobileId) return { problem: 'Enter the Mobile ID (up to 64 characters).' };
  const password = String(body?.password ?? '').trim();
  if (!password || password.length > 100 || /[\u0000-\u001f\u007f]/.test(password)) return { problem: 'Enter the password (up to 100 characters).' };
  return { login: { mobileId, password } };
}

// Never holds the password itself: the player asks for it with one tap.
function formatRequest(row, { forStaff = false } = {}) {
  return {
    id: Number(row.id),
    code: requestCode(row.id),
    game: row.game_name,
    accountType: row.account_type,
    status: row.status,
    needs: readNeeds(row.needs),
    note: row.player_note || null,
    message: row.staff_message || null,
    mobileId: row.login_id || null,
    loginSentAt: row.login_sent_at || null,
    createdAt: row.created_at,
    processedAt: row.processed_at,
    ...(forStaff ? {
      fullName: row.full_name,
      email: row.email,
      phone: row.contact_phone,
      processedBy: row.processed_by,
      waitingSeconds: Math.max(0, Number(row.waiting_seconds) || 0),
      room: { id: Number(row.game_room_id), name: row.room_name },
      player: { name: row.player_name || row.full_name, phone: row.customer_phone, isWaiting: row.player_status === 'pending_review' },
    } : {}),
  };
}

// ---------- Player ----------

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const owner = [req.customerPhone, requestRoomId(req)];
    const [[account]] = await db.query('SELECT name, email, phone FROM applications WHERE phone = ? AND game_room_id = ?', owner);
    // Their newest requests, for the page of a player who has no notifications yet.
    const [recent] = await db.query('SELECT * FROM game_account_requests WHERE customer_phone = ? AND game_room_id = ? ORDER BY id DESC LIMIT 5', owner);
    return res.json({
      success: true,
      hours: await requestHours.ofRoom(requestRoomId(req)),
      requests: recent.map((row) => formatRequest(row)),
      games: GAMES,
      contact: { fullName: account?.name || '', email: account?.email || '', phone: account?.phone || '' },
    });
  } catch (error) {
    return failed(res, 'load game account form', error);
  }
});

// The logins the staff sent, for the player's dashboard.
router.get('/me/logins', requireCustomerAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT * FROM game_account_requests
       WHERE customer_phone = ? AND game_room_id = ? AND status = 'completed' AND login_password IS NOT NULL
       ORDER BY login_sent_at DESC, id DESC LIMIT 50`,
      [req.customerPhone, requestRoomId(req)],
    );
    return res.json({ success: true, logins: rows.map((row) => formatRequest(row)) });
  } catch (error) {
    return failed(res, 'load game logins', error);
  }
});

router.post('/me/requests', requireCustomerAuth, requestHours.open, express.json({ limit: '4kb' }), (req, res) => {
  const { request, problem } = readRequest(req.body);
  if (problem) return invalid(res, problem);
  return createRequest(req, res, request);
});

// The answer to a form the staff sent in the chat. The staff are there, so it can be sent at any hour.
router.post('/me/chat-forms/:messageId', requireCustomerAuth, express.json({ limit: '4kb' }), (req, res) => {
  const messageId = positiveId(req.params.messageId);
  if (!messageId) return invalid(res, 'Invalid form.');
  const { answer, problem } = readChatForm(req.body);
  if (problem) return invalid(res, problem);
  return createRequest(req, res, answer, messageId);
});

async function createRequest(req, res, request, messageId = null) {
  const phone = req.customerPhone;
  const gameRoomId = requestRoomId(req);
  const refuse = async (conn, status, code, message) => {
    await conn.rollback();
    return res.status(status).json({ success: false, code, message });
  };

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    // Locking the player's account row makes two quick taps take turns, so nothing is sent twice.
    const [[account]] = await conn.query('SELECT name, email, phone, status FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, gameRoomId]);
    if (!account) return await refuse(conn, 404, 'NOT_FOUND', 'Account not found.');
    if (account.status === 'rejected') return await refuse(conn, 403, 'FORBIDDEN', 'You are not in this game room.');

    if (messageId) {
      // Only a form that was sent to this player, in this game room, and not answered yet.
      const [[form]] = await conn.query(
        `SELECT m.id, r.id AS request_id FROM support_messages m LEFT JOIN game_account_requests r ON r.chat_message_id = m.id
         WHERE m.id = ? AND m.customer_phone = ? AND m.game_room_id = ? AND m.request_card IS NOT NULL`,
        [messageId, phone, gameRoomId],
      );
      if (!form) return await refuse(conn, 404, 'NOT_FOUND', 'This form is not here anymore. Please ask our team for a new one.');
      if (form.request_id) return await refuse(conn, 409, 'ALREADY_SENT', 'You already sent this form.');
    }

    if (await waitingFor(conn, phone, gameRoomId, request.game)) {
      return await refuse(conn, 409, 'ALREADY_WAITING', `Your ${request.game} request is already waiting. Our team will contact you soon.`);
    }

    const id = await openRequest(conn, { actor: req.user, phone, gameRoomId, account, request, messageId });
    await conn.commit();
    if (messageId) chatChanged(phone, gameRoomId);

    const [[row]] = await db.query('SELECT * FROM game_account_requests WHERE id = ?', [id]);
    return res.status(201).json({ success: true, request: formatRequest(row) });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    return failed(res, 'create game account request', error);
  } finally {
    conn?.release();
  }
}

// The password of the player's own game account, only when they tap Show or Copy.
router.get('/me/requests/:id/password', requireCustomerAuth, async (req, res) => {
  try {
    const id = positiveId(req.params.id);
    const [[row]] = id ? await db.query(
      "SELECT login_password FROM game_account_requests WHERE id = ? AND customer_phone = ? AND game_room_id = ? AND status = 'completed'",
      [id, req.customerPhone, requestRoomId(req)],
    ) : [[]];
    if (!row?.login_password) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'No login found.' });
    const password = unlock(row.login_password, id);
    if (password === null) return res.status(409).json({ success: false, code: 'UNREADABLE', message: 'We can’t show this password anymore. Please ask our team to send it again.' });
    return res.json({ success: true, password });
  } catch (error) {
    return failed(res, 'show game password', error);
  }
});

// ---------- Supervisor ----------

// The same rooms as Game Credit and Members Approval (staffRooms.js): a grandmaster sees all of them, a supervisor
// their own and the assigned ones. A request of another room than the one in the address answers as not found.
const staff = [requireSupervisorAuth, chosenRoom('game_accounts')];

async function waitingIn(roomIds) {
  const [rows] = await db.query("SELECT game_room_id, COUNT(*) AS total FROM game_account_requests WHERE game_room_id IN (?) AND status = 'pending' GROUP BY game_room_id", [roomIds]);
  return new Map(rows.map((row) => [Number(row.game_room_id), Number(row.total)]));
}

router.get('/summary', ...staff, async (req, res) => {
  try {
    const waiting = await waitingIn(roomIdsOf(req));
    return res.json({ success: true, waiting: [...waiting.values()].reduce((sum, count) => sum + count, 0) });
  } catch (error) {
    return failed(res, 'load game account summary', error);
  }
});

// The game rooms this person may open here, with how many requests wait in each.
router.get('/requests/rooms', requireSupervisorAuth, async (req, res) => {
  try {
    const [rooms, title] = await Promise.all([staffRooms(req, 'game_accounts'), staffTitle(req)]);
    const waiting = await waitingIn(rooms.map((room) => room.id));
    return res.json({ success: true, title, ownRoomId: requestRoomId(req), rooms: rooms.map((room) => ({ ...room, count: waiting.get(room.id) || 0 })) });
  } catch (error) {
    return failed(res, 'load game account rooms', error);
  }
});

const STAFF_SELECT = `SELECT r.*, a.name AS player_name, a.status AS player_status, room.name AS room_name, TIMESTAMPDIFF(SECOND, r.created_at, NOW()) AS waiting_seconds
  FROM game_account_requests r
  JOIN applications a ON a.phone = r.customer_phone AND a.game_room_id = r.game_room_id
  JOIN game_rooms room ON room.id = r.game_room_id`;

router.get('/requests', ...staff, async (req, res) => {
  try {
    const filter = Object.hasOwn(FILTERS, String(req.query.status)) ? String(req.query.status) : 'pending';
    const rooms = roomIdsOf(req);
    const words = searchWords(req.query.q);
    const digits = searchDigits(req.query.q);
    const found = words.map(() => " AND CONCAT_WS(' ', a.name, r.full_name, r.email, r.customer_phone, r.contact_phone, r.game_name, r.login_id, CONCAT('GA-', LPAD(r.id, 4, '0'))) LIKE ?").join('');
    const search = words.length ? ` AND ((1 = 1${found})${digits ? ' OR r.customer_phone LIKE ?' : ''})` : '';
    const order = { pending: 'r.id ASC', all: 'r.id DESC' }[filter] || 'r.processed_at DESC, r.id DESC';
    const [rows] = await db.query(
      `${STAFF_SELECT} WHERE r.game_room_id IN (?) AND ${FILTERS[filter]}${search} ORDER BY ${order} LIMIT 300`,
      [rooms, ...words, ...(words.length && digits ? [digits] : [])],
    );
    const [totals] = await db.query('SELECT status, COUNT(*) AS total FROM game_account_requests WHERE game_room_id IN (?) GROUP BY status', [rooms]);
    const counts = { all: 0, pending: 0, completed: 0, rejected: 0 };
    for (const { status, total } of totals) {
      counts.all += Number(total);
      counts[status] = Number(total);
    }
    return res.json({ success: true, requests: rows.map((row) => formatRequest(row, { forStaff: true })), counts });
  } catch (error) {
    return failed(res, 'load game account requests', error);
  }
});

async function saveLogin(conn, row, { mobileId, password }) {
  const id = Number(row.id);
  await conn.query('UPDATE game_account_requests SET login_id = ?, login_password = ?, login_sent_at = NOW() WHERE id = ?', [mobileId, lock(password, id), id]);
  await keepMobileId(conn, row, mobileId);
}

async function finishRequest(req, res, status, message, login = null) {
  const id = positiveId(req.params.id);
  if (!id) return invalid(res, 'Invalid request.');
  const done = status === 'completed';
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    // Another room's request answers as not found.
    const [[row]] = await conn.query('SELECT * FROM game_account_requests WHERE id = ? AND game_room_id = ? FOR UPDATE', [id, requestRoomId(req)]);
    if (!row || row.status !== 'pending') {
      await conn.rollback();
      return row
        ? res.status(409).json({ success: false, code: 'NOT_PENDING', message: `This request was already ${row.status}.` })
        : res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Request not found.' });
    }
    if (login) await saveLogin(conn, row, login);
    await conn.query(
      'UPDATE game_account_requests SET status = ?, staff_message = ?, processed_at = NOW(), processed_by = ? WHERE id = ?',
      [status, message, String(req.user.name || req.user.username || 'Supervisor').slice(0, 255), id],
    );
    await writeAuditLog(req.user, done ? 'game_account_completed' : 'game_account_rejected', 'customer', row.customer_phone, { request: requestCode(id), game: row.game_name, ...(message ? { message } : {}) }, conn);
    await createNotification({
      connection: conn,
      gameRoomId: row.game_room_id,
      recipientRole: 'customer',
      recipientId: row.customer_phone,
      title: done ? 'Your game account is ready 🎮' : 'Game account request not approved',
      message: done
        ? `Your ${row.game_name} account is set up. Open it to see your Mobile ID and password.${message ? ` ${message}` : ''}`
        : `Your ${row.game_name} account request (${requestCode(id)}) was not approved: ${message}`,
      type: done ? 'success' : 'warning',
      eventKey: `game-account:${id}:${status}`,
      actionUrl: done ? '/customer/game-logins' : '/customer/request-account',
    });
    await conn.commit();
    if (row.chat_message_id) chatChanged(row.customer_phone, row.game_room_id);
    const [[updated]] = await db.query(`${STAFF_SELECT} WHERE r.id = ?`, [id]);
    return res.json({ success: true, request: formatRequest(updated, { forStaff: true }) });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    return failed(res, `${status} game account request`, error);
  } finally {
    conn?.release();
  }
}

router.post('/requests/:id/complete', ...staff, express.json({ limit: '2kb' }), (req, res) => {
  const { login, problem } = readLogin(req.body);
  if (problem) return invalid(res, problem);
  const typed = String(req.body?.message ?? '').trim();
  const message = cleanLine(typed, 255);
  if (typed && !message) return invalid(res, 'The message can be up to 255 characters.');
  return finishRequest(req, res, 'completed', message, login);
});

router.post('/requests/:id/reject', ...staff, express.json({ limit: '2kb' }), (req, res) => {
  const message = cleanLine(req.body?.message, 255);
  if (!message || message.length < 3) return invalid(res, 'Write a short reason for the player (up to 255 characters).');
  return finishRequest(req, res, 'rejected', message);
});

// A new password, or a typing mistake: the staff send the login again.
router.post('/requests/:id/login', ...staff, express.json({ limit: '2kb' }), async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return invalid(res, 'Invalid request.');
  const { login, problem } = readLogin(req.body);
  if (problem) return invalid(res, problem);
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[row]] = await conn.query("SELECT * FROM game_account_requests WHERE id = ? AND game_room_id = ? AND status = 'completed' FOR UPDATE", [id, requestRoomId(req)]);
    if (!row) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Request not found.' });
    }
    await saveLogin(conn, row, login);
    await writeAuditLog(req.user, 'game_account_login_changed', 'customer', row.customer_phone, { request: requestCode(id), game: row.game_name }, conn);
    await createNotification({
      connection: conn,
      gameRoomId: row.game_room_id,
      recipientRole: 'customer',
      recipientId: row.customer_phone,
      title: 'Your game login changed',
      message: `Your ${row.game_name} login was updated. Open it to see your Mobile ID and password.`,
      eventKey: `game-account:${id}:login:${Date.now()}`,
      actionUrl: '/customer/game-logins',
    });
    await conn.commit();
    const [[updated]] = await db.query(`${STAFF_SELECT} WHERE r.id = ?`, [id]);
    return res.json({ success: true, request: formatRequest(updated, { forStaff: true }) });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    return failed(res, 'change game login', error);
  } finally {
    conn?.release();
  }
});

module.exports = { router };

const express = require('express');
const { EventEmitter } = require('events');
const { randomUUID } = require('crypto');
const { pipeline } = require('stream');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { requireAuth, signAnonymousSupportToken } = require('./auth');
const { DEFAULT_GAME_ROOM_ID, requestRoomId, findRoomByCode, roomIdFromPayload } = require('./gameRooms');
const { isFeatureOn } = require('./roomFeatures');
const { chosenRoom, roomIdsOf, searchDigits, searchWords, staffRooms, staffTitle } = require('./staffRooms');
const { CARDS, readNeeds } = require('./accountNeeds');
const { addChatHelp, openHelp, forStaff, chatsNeedingHelp } = require('./chatHelp');
const { QUIET_MINUTES, addChatStrikes, presence } = require('./chatStrikes');
const { router: savedRepliesRouter } = require('./savedReplies');
const { storeChatAttachment, readChatAttachment, readChatAttachmentPart, removeChatAttachment } = require('./services/chatAttachmentStorage');

const router = express.Router();
// Every chat belongs to one game room, and a room's staff only see their own room's chats.
// Anonymous visitors reach the room whose link they came from (Freeplay Kingz without one);
// their chat token names that room.
function anonymousRoomId(user) {
  return roomIdFromPayload(user) || DEFAULT_GAME_ROOM_ID;
}

// 'message' events carry (conversationKey, gameRoomId) so staff streams only wake for their room.
const events = new EventEmitter();
events.setMaxListeners(0);
// MySQL refuses rows over max_allowed_packet (64 MB by default), so stay well under it.
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
// Chats show the last 30 days. Older messages and their files are hidden but kept until
// day 90 so they can be recovered if needed, then deleted for good.
const retentionFilter = 'created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
const KEEP_DAYS = 90;
const staffRoles = new Set(['supervisor', 'basic']);
const anonymousSessions = new Map();
const RECONNECT_GRACE_MS = 10000;
// Which visitors are connected lives in memory, so a restart or deploy forgets every open
// visitor chat. For a short while after start-up, a visitor whose chat this server never saw
// (and that has messages) is let back into the same chat. Chats this server ended stay ended.
const SERVER_STARTED_AT = Date.now();
const RESTART_RECOVERY_MS = 2 * 60 * 1000;
const endedSessions = new Set();

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

function isAnonymousSessionActive(sessionId) {
  const session = anonymousSessions.get(sessionId);
  return Boolean(session && session.connections > 0);
}

function endAnonymousSession(sessionId) {
  const session = anonymousSessions.get(sessionId);
  if (!session) return;
  clearTimeout(session.timer);
  anonymousSessions.delete(sessionId);
  endedSessions.add(sessionId);
  events.emit('message', `anonymous:${sessionId}`, session.gameRoomId);
}

function scheduleSessionEnd(sessionId, session) {
  clearTimeout(session.timer);
  session.timer = setTimeout(() => {
    if (anonymousSessions.get(sessionId) === session && session.connections === 0) {
      endAnonymousSession(sessionId);
    }
  }, RECONNECT_GRACE_MS);
  session.timer.unref();
}

function isStaff(user) {
  return staffRoles.has(user.role);
}

function anonymousSessionId(conversationId) {
  const match = /^anon:([0-9a-f-]{36})$/i.exec(conversationId || '');
  return match?.[1] || null;
}

function getConversationFilter(req) {
  if (req.chatSessionId) {
    return { sql: 'anonymous_session_id = ? AND game_room_id = ?', params: [req.chatSessionId, req.chatRoomId] };
  }
  return { sql: 'customer_phone = ? AND game_room_id = ?', params: [req.chatPhone, req.chatRoomId] };
}

async function getPrechatDetails(sessionId) {
  const [rows] = await db.query(
    `SELECT JSON_UNQUOTE(JSON_EXTRACT(prechat_details, '$.facebookName')) AS facebookName,
            JSON_UNQUOTE(JSON_EXTRACT(prechat_details, '$.currentIssue')) AS currentIssue,
            JSON_UNQUOTE(JSON_EXTRACT(prechat_details, '$.groupName')) AS groupName
     FROM support_messages WHERE anonymous_session_id = ? AND prechat_details IS NOT NULL
     AND ${retentionFilter} ORDER BY id ASC LIMIT 1`,
    [sessionId],
  );
  return rows[0] || null;
}

function validateFile(type, data) {
  if (!Buffer.isBuffer(data) || !data.length) return 'Choose a file to upload.';
  if (data.length > MAX_ATTACHMENT_BYTES) return 'Attachments must be 50 MB or smaller.';
  const isIsoBmff = data.length >= 12 && data.toString('ascii', 4, 8) === 'ftyp';
  const brand = isIsoBmff ? data.toString('ascii', 8, 12) : '';
  const is3gp = /^3gp\d$/.test(brand);
  const is3g2 = /^3g2[a-z0-9]$/.test(brand);
  const isQuickTime = brand === 'qt  ';
  const isWebm = data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const valid = {
    'image/jpeg': () => data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255,
    'image/png': () => data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/gif': () => data.length >= 6 && ['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6)),
    'image/webp': () => data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
    'application/pdf': () => data.subarray(0, 5).toString('ascii') === '%PDF-',
    'video/mp4': () => isIsoBmff && !is3gp && !is3g2 && !isQuickTime,
    'video/quicktime': () => isIsoBmff && (isQuickTime || !is3gp && !is3g2),
    'video/3gpp': () => isIsoBmff && is3gp,
    'video/3gpp2': () => isIsoBmff && is3g2,
    'video/webm': () => isWebm,
    'video/x-m4v': () => isIsoBmff && (brand.startsWith('M4V') || brand === 'mp42'),
  };
  if (['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'].includes(type)) {
    return 'iPhone HEIC photos are not supported. Choose the photo from your Photos library or send a screenshot instead.';
  }
  if (!valid[type]) return 'Only JPEG, PNG, GIF, WebP, PDF, MP4, MOV, 3GP, 3G2 and WebM files are supported.';
  if (!valid[type]()) return 'The file does not match its declared type.';
  return null;
}

// The type a chat file really has. Phones and computers go by the name's ending, and pictures
// saved from a website often have the wrong one (or none), so the file itself decides.
const CHAT_FILE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf', 'video/3gpp', 'video/3gpp2', 'video/quicktime', 'video/mp4', 'video/webm'];

function chatFileType(type, data) {
  if (Buffer.isBuffer(data) && data.length >= 12 && /^ftyp(hei|hev|mif1|msf1)/.test(data.toString('ascii', 4, 12))) return 'image/heic';
  if (!validateFile(type, data)) return type;
  // For .mov, validateFile also takes an MP4: only a real one is called that here.
  const isMp4 = !validateFile('video/mp4', data);
  return CHAT_FILE_TYPES.find((other) => !(other === 'video/quicktime' && isMp4) && !validateFile(other, data)) || type;
}

// A player still waiting for approval may ask the staff questions too; one who was turned down may not.
const CHAT_STATUSES = "('approved', 'pending_review')";

async function getChatCustomer(phone, gameRoomId) {
  const [rows] = await db.query(
    `SELECT phone, name FROM applications WHERE phone = ? AND game_room_id = ? AND status IN ${CHAT_STATUSES}`,
    [phone, gameRoomId],
  );
  return rows[0] || null;
}

async function authorizeConversation(req, res, next) {
  const phone = req.user.role === 'customer' ? req.user.phone : null;
  const sessionId = req.user.role === 'anonymous' ? req.user.sessionId : null;
  const requestedSessionId = anonymousSessionId(req.params.phone);
  if (req.user.role === 'customer') req.chatPhone = phone;
  else if (sessionId && req.params.phone === `anon:${sessionId}`) req.chatSessionId = sessionId;
  else if (isStaff(req.user) && requestedSessionId) req.chatSessionId = requestedSessionId;
  else if (isStaff(req.user) && req.params.phone) req.chatPhone = req.params.phone;
  else {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }
  // The conversation's room: the player's or the staff member's own room. Another room's
  // chat is then simply not found.
  req.chatRoomId = req.user.role === 'anonymous' ? anonymousRoomId(req.user) : requestRoomId(req);

  try {
    if (req.chatPhone) {
      req.chatCustomer = await getChatCustomer(req.chatPhone, req.chatRoomId);
      if (!req.chatCustomer) {
        return res.status(404).json({ success: false, message: 'Conversation not found.' });
      }
    }
    if (isStaff(req.user)) {
      const filter = getConversationFilter(req);
      const [rows] = await db.query(`SELECT id FROM support_messages WHERE ${filter.sql} AND ${retentionFilter} LIMIT 1`, filter.params);
      if (!rows[0]) return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }
    return next();
  } catch (error) {
    console.error('support conversation authorization failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to access conversation.' });
  }
}

router.post('/anonymous/session', express.json({ limit: '64kb' }), async (req, res) => {
  const fields = [
    ['facebookName', 'Facebook name', 255],
    ['currentIssue', 'Current issue', 4000],
    ['groupName', 'Group name', 255],
  ];
  const details = {};
  for (const [key, label, maxLength] of fields) {
    const value = typeof req.body?.[key] === 'string' ? req.body[key].trim() : '';
    if (!value || value.length > maxLength) {
      return res.status(400).json({ success: false, message: `${label} must contain 1 to ${maxLength} characters.` });
    }
    details[key] = value;
  }

  const sessionId = randomUUID();
  try {
    const room = req.body?.roomCode ? await findRoomByCode(req.body.roomCode) : null;
    const gameRoomId = room?.id || DEFAULT_GAME_ROOM_ID;
    const token = signAnonymousSupportToken(sessionId, gameRoomId);
    await db.execute(
      `INSERT INTO support_messages
       (customer_phone, anonymous_session_id, sender_role, sender_name, body, prechat_details, game_room_id)
       VALUES (NULL, ?, 'anonymous', 'Anonymous visitor', ?, ?, ?)`,
      [sessionId, details.currentIssue, JSON.stringify(details), gameRoomId],
    );
    const session = { connections: 0, timer: null, gameRoomId };
    anonymousSessions.set(sessionId, session);
    scheduleSessionEnd(sessionId, session);
    events.emit('message', `anonymous:${sessionId}`, gameRoomId);
    return res.status(201).json({ success: true, sessionId, token });
  } catch (error) {
    console.error('start anonymous support session failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to start chat. Please try again.' });
  }
});

router.use('/events', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store, no-transform');
  next();
});
router.use(requireAuth());
router.use(async (req, res, next) => {
  if (req.user.role === 'customer' || req.user.role === 'anonymous') return next();
  if (!isStaff(req.user)) return res.status(403).json({ success: false, message: 'Access denied.' });
  const table = req.user.role === 'supervisor' ? 'supervisors' : 'basic_users';
  try {
    // The account must still be active and still belong to the room its sign-in names.
    const [rows] = await db.query(
      `SELECT id FROM ${table} WHERE id = ? AND is_active = 1 AND game_room_id = ?`,
      [req.user.id, requestRoomId(req)],
    );
    if (!rows[0]) return res.status(403).json({ success: false, message: 'Access denied for this account.' });
    return next();
  } catch (error) {
    console.error('support account authorization failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify account access.' });
  }
});

// Only after the check above, which is about the account's own room.
router.use(chosenRoom('support_chat'));
router.use('/saved-replies', savedRepliesRouter);
addChatStrikes(router);
addChatHelp(router, {
  authorizeConversation,
  changed: ({ chatPhone, chatSessionId, chatRoomId }) => events.emit('message', chatSessionId ? `anonymous:${chatSessionId}` : `customer:${chatPhone}`, chatRoomId),
});

router.post('/anonymous/session/end', (req, res) => {
  if (req.user.role !== 'anonymous') return res.status(403).json({ success: false, message: 'Access denied.' });
  endAnonymousSession(req.user.sessionId);
  return res.json({ success: true });
});

router.get('/anonymous/session/details', async (req, res) => {
  if (req.user.role !== 'anonymous') return res.status(403).json({ success: false, message: 'Access denied.' });
  try {
    const details = await getPrechatDetails(req.user.sessionId);
    if (!details) return res.status(404).json({ success: false, message: 'Chat details are no longer available.' });
    res.set('Cache-Control', 'private, no-store');
    return res.json({ success: true, details });
  } catch (error) {
    console.error('load anonymous support details failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to retrieve your previous chat details.' });
  }
});

async function recoverSessionAfterRestart(sessionId, gameRoomId) {
  if (Date.now() - SERVER_STARTED_AT > RESTART_RECOVERY_MS || endedSessions.has(sessionId)) return null;
  const [rows] = await db.query(
    `SELECT id FROM support_messages WHERE anonymous_session_id = ? AND game_room_id = ? AND ${retentionFilter} LIMIT 1`,
    [sessionId, gameRoomId],
  );
  if (!rows[0] || endedSessions.has(sessionId)) return null;
  if (!anonymousSessions.has(sessionId)) anonymousSessions.set(sessionId, { connections: 0, timer: null, gameRoomId });
  return anonymousSessions.get(sessionId);
}

router.get('/events', async (req, res) => {
  if (!isStaff(req.user) && req.user.role !== 'customer' && req.user.role !== 'anonymous') return res.status(403).end();
  let session = req.user.role === 'anonymous' ? anonymousSessions.get(req.user.sessionId) : null;
  if (req.user.role === 'anonymous' && !session) {
    try {
      session = await recoverSessionAfterRestart(req.user.sessionId, anonymousRoomId(req.user));
    } catch (error) {
      console.error('recover anonymous support session failed:', error);
      return res.status(500).json({ success: false, message: 'Unable to reconnect your chat. Please try again.' });
    }
    // The visitor may have gone while we checked; do not count a connection nobody holds.
    if (req.socket.destroyed) {
      if (session && session.connections === 0) scheduleSessionEnd(req.user.sessionId, session);
      return undefined;
    }
  }
  if (req.user.role === 'anonymous' && !session) {
    return res.status(410).json({ success: false, message: 'This chat session has ended. Start a new chat.' });
  }
  if (session) {
    clearTimeout(session.timer);
    session.connections += 1;
    if (session.connections === 1) events.emit('message', `anonymous:${req.user.sessionId}`, session.gameRoomId);
  }
  res.set({ 'Content-Type': 'text/event-stream', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('event: ready\ndata: {}\n\n');
  const userConversationKey = req.user.role === 'anonymous'
    ? `anonymous:${req.user.sessionId}`
    : `customer:${req.user.phone}`;
  const ownRoomIds = req.user.role === 'anonymous' ? [anonymousRoomId(req.user)] : roomIdsOf(req);
  const onMessage = (conversationKey, gameRoomId) => {
    // Staff hear about the rooms they may read; a player about their own chat in the room they are in.
    if (ownRoomIds.includes(Number(gameRoomId)) && (isStaff(req.user) || conversationKey === userConversationKey)) {
      res.write('event: change\ndata: {}\n\n');
    }
  };
  events.on('message', onMessage);
  // Only the messenger keeps this open, so this is who is there to answer (chatStrikes.js).
  const leave = req.user.role === 'basic' ? presence.enter({ id: req.user.id, roomId: requestRoomId(req), name: req.user.name || req.user.username }) : null;
  const heartbeat = setInterval(() => {
    if (req.user.exp && Date.now() >= req.user.exp * 1000) return res.end();
    res.write(': heartbeat\n\n');
  }, 15000);
  req.on('close', () => {
    clearInterval(heartbeat);
    events.off('message', onMessage);
    leave?.();
    if (session && anonymousSessions.get(req.user.sessionId) === session) {
      session.connections -= 1;
      if (session.connections === 0) {
        events.emit('message', `anonymous:${req.user.sessionId}`, session.gameRoomId);
        scheduleSessionEnd(req.user.sessionId, session);
      }
    }
  });
});

router.get('/unread', async (req, res) => {
  try {
    let sql;
    let params = [];
    if (isStaff(req.user)) {
      sql = `SELECT COUNT(*) AS unreadCount FROM support_messages m
             LEFT JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id
             WHERE m.game_room_id IN (?) AND m.read_at IS NULL AND m.sender_role IN ('customer', 'anonymous')
               AND m.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
               AND (m.customer_phone IS NULL OR a.status IN ${CHAT_STATUSES})`;
      params = [roomIdsOf(req)];
    } else {
      const column = req.user.role === 'customer' ? 'customer_phone' : 'anonymous_session_id';
      params = [
        req.user.role === 'customer' ? req.user.phone : req.user.sessionId,
        req.user.role === 'customer' ? requestRoomId(req) : anonymousRoomId(req.user),
      ];
      sql = `SELECT COUNT(*) AS unreadCount FROM support_messages
             WHERE ${column} = ? AND game_room_id = ? AND read_at IS NULL AND sender_role IN ('supervisor', 'basic')
               AND ${retentionFilter}`;
    }
    const [rows] = await db.query(sql, params);
    return res.json({ success: true, unreadCount: Number(rows[0].unreadCount) });
  } catch (error) {
    console.error('load support unread count failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to load unread chat count.' });
  }
});

// The latest message of every chat in these rooms, newest first. `words`: only chats of a player (or visitor)
// whose name, Mobile ID, Player ID or phone has all of them.
async function listConversations({ roomIds, before = Number.MAX_SAFE_INTEGER, words = [], digits = null, limit = 50 }) {
  const needHelp = await chatsNeedingHelp(roomIds);
  const found = words.map(() => "CONCAT_WS(' ', name, phone, mobileId, playerId) LIKE ?").join(' AND ');
  const [rows] = await db.query(
    `SELECT CASE WHEN m.customer_phone IS NULL THEN CONCAT('anon:', m.anonymous_session_id) ELSE m.customer_phone END AS phone,
            m.game_room_id AS roomId, room.name AS roomName,
            CASE WHEN m.customer_phone IS NULL THEN COALESCE(
              (SELECT NULLIF(JSON_UNQUOTE(JSON_EXTRACT(details.prechat_details, '$.facebookName')), '')
               FROM support_messages details
               WHERE details.anonymous_session_id = m.anonymous_session_id
                 AND details.prechat_details IS NOT NULL
                 AND details.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
               ORDER BY details.id ASC LIMIT 1),
              'Anonymous visitor'
            ) ELSE COALESCE(a.name, 'Anonymous visitor') END AS name,
            a.player_mobile_id AS mobileId, a.player_id AS playerId,
            m.customer_phone IS NULL AS isAnonymous, COALESCE(a.status = 'pending_review', 0) AS isWaiting,
            m.id AS lastMessageId, m.created_at AS lastMessageAt, latest.unread_count AS unreadCount,
            LEFT(m.body, 160) AS lastText, m.attachment_type AS lastFileType,
            m.sender_role AS lastSenderRole,
            (SELECT staff.sender_name FROM support_messages staff WHERE staff.id = latest.last_staff_id) AS lastAnsweredBy,
            TIMESTAMPDIFF(SECOND, m.created_at, NOW()) AS lastMessageSecondsAgo,
            (SELECT TIMESTAMPDIFF(SECOND, MIN(w.created_at), NOW())
             FROM support_messages w
             WHERE w.game_room_id = m.game_room_id AND w.customer_phone <=> m.customer_phone AND w.anonymous_session_id <=> m.anonymous_session_id
               AND w.sender_role IN ('customer', 'anonymous') AND w.id > COALESCE(latest.last_staff_id, 0)
               AND w.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS waitingSeconds,
            (SELECT TIMESTAMPDIFF(SECOND, MAX(w.created_at), NOW())
             FROM support_messages w
             WHERE w.game_room_id = m.game_room_id AND w.customer_phone = m.customer_phone AND w.sender_role = 'customer'
               AND w.id > COALESCE(latest.last_staff_id, 0) AND w.created_at >= DATE_SUB(NOW(), INTERVAL ${QUIET_MINUTES} MINUTE)
               AND NOT EXISTS (SELECT 1 FROM support_messages earlier
                 WHERE earlier.game_room_id = w.game_room_id AND earlier.customer_phone = w.customer_phone AND earlier.sender_role = 'customer'
                   AND earlier.id < w.id AND earlier.id > COALESCE(latest.last_staff_id, 0) AND earlier.created_at > DATE_SUB(w.created_at, INTERVAL ${QUIET_MINUTES} MINUTE))) AS strikeSeconds
     FROM support_messages m LEFT JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id
     JOIN game_rooms room ON room.id = m.game_room_id
     JOIN (SELECT game_room_id, customer_phone, anonymous_session_id, MAX(id) AS last_id,
                  MAX(CASE WHEN sender_role IN ('supervisor', 'basic') THEN id END) AS last_staff_id,
                  SUM(read_at IS NULL AND sender_role IN ('customer', 'anonymous')) AS unread_count
           FROM support_messages
           WHERE game_room_id IN (?) AND ${retentionFilter} GROUP BY game_room_id, customer_phone, anonymous_session_id) latest ON latest.last_id = m.id
     WHERE m.game_room_id IN (?) AND m.id < ? AND (m.customer_phone IS NULL OR a.status IN ${CHAT_STATUSES})
     ${words.length ? `HAVING (${found})${digits ? ' OR phone LIKE ?' : ''}` : ''}
     ORDER BY m.id DESC LIMIT ${limit + 1}`, [roomIds, roomIds, before, ...words, ...(words.length && digits ? [digits] : [])],
  );
  // Ages come from the database clock, so they stay right whatever time zone the
  // database or this server runs in. waitingSeconds: how long the customer's oldest
  // unanswered message has waited for a staff reply (null when nothing is waiting). strikeSeconds: the same
  // for the 5-minute strikes, where a message after a long quiet time starts again (chatStrikes.js).
  const conversations = rows.slice(0, limit).map((row) => ({
    ...row,
    roomId: Number(row.roomId),
    isWaiting: Boolean(Number(row.isWaiting)),
    needsManager: needHelp.has(`${row.roomId}:${row.phone}`),
    lastMessageSecondsAgo: row.lastMessageSecondsAgo === null || row.lastMessageSecondsAgo === undefined
      ? null : Math.max(0, Number(row.lastMessageSecondsAgo)),
    waitingSeconds: row.waitingSeconds === null || row.waitingSeconds === undefined
      ? null : Math.max(0, Number(row.waitingSeconds)),
    strikeSeconds: row.strikeSeconds === null || row.strikeSeconds === undefined ? null : Math.max(0, Number(row.strikeSeconds)),
    isActive: row.isAnonymous ? isAnonymousSessionActive(anonymousSessionId(row.phone)) : true,
  }));
  return { conversations, hasMore: rows.length > limit };
}

router.get('/conversations', async (req, res) => {
  if (!isStaff(req.user)) return res.status(403).json({ success: false, message: 'Access denied.' });
  const before = Number(req.query.before || Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) return res.status(400).json({ success: false, message: 'Invalid cursor.' });
  try {
    return res.json({ success: true, ...await listConversations({ roomIds: roomIdsOf(req), before }) });
  } catch (error) {
    console.error('support inbox failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to load conversations.' });
  }
});

// The game rooms this person may read chats of, with how many chats have something unread in each.
router.get('/rooms', async (req, res) => {
  if (!isStaff(req.user)) return res.status(403).json({ success: false, message: 'Access denied.' });
  try {
    const [rooms, title] = await Promise.all([staffRooms(req, 'support_chat'), staffTitle(req)]);
    const ids = rooms.map((room) => room.id);
    const [rows] = await db.query(
      `SELECT m.game_room_id AS roomId, COUNT(DISTINCT COALESCE(m.customer_phone, m.anonymous_session_id)) AS total FROM support_messages m
       LEFT JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id
       WHERE m.game_room_id IN (?) AND m.read_at IS NULL AND m.sender_role IN ('customer', 'anonymous')
         AND m.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
         AND (m.customer_phone IS NULL OR a.status IN ${CHAT_STATUSES})
       GROUP BY m.game_room_id`,
      [ids],
    );
    const unread = new Map(rows.map((row) => [Number(row.roomId), Number(row.total)]));
    // Forms for the player are only for rooms that use them.
    const forms = await Promise.all(ids.map(async (id) => await isFeatureOn(id, 'game_accounts') && !await isFeatureOn(id, 'live_chat')));
    return res.json({ success: true, title, ownRoomId: requestRoomId(req), rooms: rooms.map((room, index) => ({ ...room, count: unread.get(room.id) || 0, forms: forms[index] })) });
  } catch (error) {
    console.error('load chat rooms failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to load your game rooms.' });
  }
});

// Search like in other chat apps: the people whose name, Mobile ID, Player ID or phone fits, and every
// message (or file name) with all the words, newest first. Only the last 30 days, like the chats themselves.
const SEARCH_CHATS = 20;
const SEARCH_MESSAGES = 40;
router.get('/search', async (req, res) => {
  if (!isStaff(req.user)) return res.status(403).json({ success: false, message: 'Access denied.' });
  const words = searchWords(req.query.q);
  if (words.join('').replace(/%/g, '').length < 2) return res.json({ success: true, conversations: [], messages: [], moreMessages: false });
  try {
    const roomIds = roomIdsOf(req);
    const [{ conversations }, [rows]] = await Promise.all([
      listConversations({ roomIds, words, digits: searchDigits(req.query.q), limit: SEARCH_CHATS }),
      db.query(
        `SELECT m.id, m.game_room_id AS roomId, room.name AS roomName, m.sender_role AS senderRole, m.sender_name AS senderName, m.body, m.attachment_name AS fileName,
                COALESCE(m.customer_phone, CONCAT('anon:', m.anonymous_session_id)) AS phone, COALESCE(a.name, 'Anonymous visitor') AS name,
                TIMESTAMPDIFF(SECOND, m.created_at, NOW()) AS secondsAgo
         FROM support_messages m
         JOIN game_rooms room ON room.id = m.game_room_id
         LEFT JOIN applications a ON a.phone = m.customer_phone AND a.game_room_id = m.game_room_id
         WHERE m.game_room_id IN (?) AND m.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND (m.customer_phone IS NULL OR a.status IN ${CHAT_STATUSES})
           ${words.map(() => "AND CONCAT_WS(' ', m.body, m.attachment_name) LIKE ?").join(' ')}
         ORDER BY m.id DESC LIMIT ${SEARCH_MESSAGES + 1}`,
        [roomIds, ...words],
      ),
    ]);
    return res.json({
      success: true, conversations, moreMessages: rows.length > SEARCH_MESSAGES,
      messages: rows.slice(0, SEARCH_MESSAGES).map((row) => ({ ...row, id: Number(row.id), roomId: Number(row.roomId), secondsAgo: Math.max(0, Number(row.secondsAgo) || 0) })),
    });
  } catch (error) {
    console.error('search chats failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to search the chats.' });
  }
});

router.post('/conversations/:phone/read', authorizeConversation, express.json({ limit: '1kb' }), async (req, res) => {
  const throughId = Number(req.body?.throughId);
  if (!Number.isSafeInteger(throughId) || throughId < 1) {
    return res.status(400).json({ success: false, message: 'Invalid message ID.' });
  }
  try {
    const filter = getConversationFilter(req);
    const senderRoles = isStaff(req.user) ? ['customer', 'anonymous'] : ['supervisor', 'basic'];
    const [result] = await db.query(
      `UPDATE support_messages SET read_at = NOW()
       WHERE ${filter.sql} AND id <= ? AND sender_role IN (?, ?) AND read_at IS NULL AND ${retentionFilter}`,
      [...filter.params, throughId, ...senderRoles],
    );
    if (result.affectedRows) {
      events.emit('message', req.chatSessionId ? `anonymous:${req.chatSessionId}` : `customer:${req.chatPhone}`, req.chatRoomId);
    }
    return res.json({ success: true, markedRead: result.affectedRows });
  } catch (error) {
    console.error('mark support messages read failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to mark chat messages as read.' });
  }
});

// What became of the game account forms among these messages, by message.
async function cardAnswers(rows) {
  const ids = rows.filter((row) => row.requestCard).map((row) => row.id);
  if (!ids.length) return new Map();
  const [answers] = await db.query(
    'SELECT id, chat_message_id, game_name, needs, player_note, status, staff_message FROM game_account_requests WHERE chat_message_id IN (?)',
    [ids],
  );
  // No login here: the staff who only answer chats never see one.
  return new Map(answers.map((row) => [Number(row.chat_message_id), {
    code: `GA-${String(row.id).padStart(4, '0')}`, game: row.game_name, needs: readNeeds(row.needs), note: row.player_note || null, status: row.status, message: row.staff_message || null,
  }]));
}

router.get('/conversations/:phone/messages', authorizeConversation, async (req, res) => {
  const before = Number(req.query.before || Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) return res.status(400).json({ success: false, message: 'Invalid cursor.' });
  try {
    const filter = getConversationFilter(req);
    const [rows] = await db.query(
      `SELECT id, sender_role AS senderRole, sender_name AS senderName, sender_staff_id AS senderStaffId, body,
              attachment_name AS attachmentName, attachment_type AS attachmentType, request_card AS requestCard, created_at AS createdAt,
              TIMESTAMPDIFF(SECOND, created_at, NOW()) AS secondsAgo,
              (SELECT room.name FROM game_rooms room WHERE room.id = support_messages.game_room_id) AS roomName
       FROM support_messages WHERE ${filter.sql} AND ${retentionFilter} AND id < ?
       ORDER BY id DESC LIMIT 51`, [...filter.params, before],
    );
    const answers = await cardAnswers(rows);
    let prechatDetails = null;
    if (req.chatSessionId && isStaff(req.user)) {
      prechatDetails = await getPrechatDetails(req.chatSessionId);
    }
    return res.json({
      success: true,
      // secondsAgo comes from the database clock, so browsers can show the real moment
      // whatever time zone the database or this server runs in.
      messages: rows.slice(0, 50).reverse().map(({ senderStaffId, requestCard, roomName, ...message }) => ({
        ...message,
        ...(requestCard ? { card: { kind: requestCard, answer: answers.get(Number(message.id)) || null } } : {}),
        // The staff answer in the game room's name: that is all a player gets. Staff also see who
        // answered, and which replies are their own. Older replies saved no account, so they match by name.
        ...(staffRoles.has(message.senderRole) && !isStaff(req.user) ? { senderName: roomName || 'Support' } : {}),
        ...(staffRoles.has(message.senderRole) && isStaff(req.user) ? {
          roomName,
          answeredByYou: message.senderRole === req.user.role && (senderStaffId === null || senderStaffId === undefined
            ? message.senderName === String(req.user.name || req.user.username || 'Staff')
            : Number(senderStaffId) === Number(req.user.id)),
        } : {}),
        ...(message.senderRole === 'customer' && req.chatCustomer?.name?.trim() ? { senderName: req.chatCustomer.name.trim() } : {}),
        secondsAgo: message.secondsAgo === null || message.secondsAgo === undefined ? null : Math.max(0, Number(message.secondsAgo)),
      })),
      hasMore: rows.length > 50,
      isActive: req.chatSessionId ? isAnonymousSessionActive(req.chatSessionId) : true,
      ...(isStaff(req.user) && req.chatSessionId ? { prechatDetails } : {}),
      ...(isStaff(req.user) ? { help: forStaff(await openHelp({ phone: req.chatPhone, sessionId: req.chatSessionId, roomId: req.chatRoomId }), req.user) } : {}),
    });
  } catch (error) {
    console.error('load support messages failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to load messages.' });
  }
});

async function insertMessage(req, res, body, name, type, data, card = null) {
  const senderName = req.user.role === 'customer'
    ? 'Customer'
    : req.user.role === 'anonymous'
      ? 'Anonymous visitor'
      : String(req.user.name || req.user.username || 'Staff').slice(0, 255);
  try {
    if (req.chatSessionId && !isAnonymousSessionActive(req.chatSessionId)) {
      return res.status(409).json({ success: false, code: 'CHAT_SESSION_INACTIVE', message: 'This visitor is no longer connected. Replies are disabled.' });
    }
    const attachmentKey = data ? await storeChatAttachment(type, data) : null;
    try {
      await db.execute(
        `INSERT INTO support_messages (customer_phone, anonymous_session_id, sender_role, sender_name, sender_staff_id, body, attachment_name, attachment_type, attachment_key, game_room_id, request_card)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.chatPhone || null, req.chatSessionId || null, req.user.role, senderName, isStaff(req.user) ? Number(req.user.id) || null : null,
          body, name, type, attachmentKey, req.chatRoomId, card],
      );
    } catch (error) {
      if (attachmentKey) await removeChatAttachment(attachmentKey).catch(() => {});
      throw error;
    }
    const conversationKey = req.chatSessionId ? `anonymous:${req.chatSessionId}` : `customer:${req.chatPhone}`;
    events.emit('message', conversationKey, req.chatRoomId);
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('send support message failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to send message.' });
  }
}

router.post('/conversations/:phone/messages', authorizeConversation, express.json(), async (req, res) => {
  const body = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!body || body.length > 4000) return res.status(400).json({ success: false, message: 'Message must contain 1 to 4000 characters.' });
  return insertMessage(req, res, body, null, null, null);
});

// The staff send the player a short form: lost game ID, or a new game account. The player answers it
// in the chat (gameAccounts.js), and it then waits for the supervisors like every other request.
router.post('/conversations/:phone/request-card', authorizeConversation, express.json({ limit: '1kb' }), async (req, res) => {
  const { kind } = req.body || {};
  if (!isStaff(req.user)) return res.status(403).json({ success: false, message: 'Access denied.' });
  if (typeof kind !== 'string' || !Object.hasOwn(CARDS, kind)) return res.status(400).json({ success: false, message: 'Choose a form to send.' });
  if (!req.chatPhone) return res.status(400).json({ success: false, message: 'Only players with an account can get this form.' });
  try {
    const [canAsk, usesLiveChat] = await Promise.all([isFeatureOn(req.chatRoomId, 'game_accounts'), isFeatureOn(req.chatRoomId, 'live_chat')]);
    if (!canAsk || usesLiveChat) return res.status(403).json({ success: false, code: 'FEATURE_OFF', message: canAsk ? 'Players use Live Chat in this game room, so they would not see this form.' : 'Game account requests are switched off in this game room.' });
  } catch (error) {
    console.error('send request form failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to send the form.' });
  }
  return insertMessage(req, res, CARDS[kind], null, null, null, kind);
});

router.post('/conversations/:phone/attachments', authorizeConversation,
  express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES }),
  async (req, res) => {
    const type = chatFileType(String(req.header('content-type') || '').toLowerCase().split(';')[0], req.body);
    const error = validateFile(type, req.body);
    if (error) return res.status(400).json({ success: false, message: /declared type/.test(error) ? 'This file can’t be opened. Please choose a photo, a video or a PDF.' : error });
    let name;
    try { name = decodeURIComponent(String(req.header('x-file-name') || 'attachment')); } catch {
      return res.status(400).json({ success: false, message: 'Invalid file name.' });
    }
    name = name.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 200) || 'attachment';
    return insertMessage(req, res, null, name, type, req.body);
  },
);

// Videos play straight from the server, a part at a time, so they show a picture and start at
// once. The browser's player cannot send the chat's sign-in, so whoever may open the chat gets
// a link to this one video that works for a few hours. Signed with a key of its own: it is no
// sign-in, and a sign-in is no video link.
const VIDEO_LINK_HOURS = 6;
const videoLinkKey = () => `${process.env.JWT_SECRET}:chat-video`;

router.get('/conversations/:phone/attachments/:id/link', authorizeConversation, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: 'Invalid attachment.' });
  try {
    const filter = getConversationFilter(req);
    const [rows] = await db.query(
      `SELECT id FROM support_messages WHERE id = ? AND ${filter.sql} AND ${retentionFilter} AND attachment_type LIKE 'video/%' AND attachment_key IS NOT NULL`,
      [id, ...filter.params],
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Attachment not found.' });
    return res.json({ success: true, token: jwt.sign({ video: id }, videoLinkKey(), { expiresIn: `${VIDEO_LINK_HOURS}h` }) });
  } catch (error) {
    console.error('make chat video link failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to open the video.' });
  }
});

// Mounted on its own in index.js (GET /api/support-video/:token), outside the chat's sign-in.
async function playVideo(req, res) {
  let id;
  try {
    id = Number(jwt.verify(req.params.token, videoLinkKey()).video);
  } catch {
    return res.status(403).json({ success: false, message: 'This video link has ended.' });
  }
  try {
    const [rows] = await db.query(`SELECT attachment_type, attachment_key FROM support_messages WHERE id = ? AND ${retentionFilter}`, [id]);
    const part = rows[0]?.attachment_key ? await readChatAttachmentPart(rows[0].attachment_key, req.header('range')) : null;
    if (!part) return res.status(404).json({ success: false, message: 'Attachment not found.' });
    if (part.status === 416) return res.status(416).end();
    // iPhone videos (.mov, .m4v) are MP4 inside; some browsers refuse them under their own name.
    const type = ['video/quicktime', 'video/x-m4v'].includes(rows[0].attachment_type) ? 'video/mp4' : rows[0].attachment_type;
    res.status(part.status).set({ 'Content-Type': type, 'Content-Length': String(part.length), 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    if (part.contentRange) res.set('Content-Range', part.contentRange);
    // The player drops a part whenever it wants another one: that is no error.
    return pipeline(part.stream, res, (error) => {
      if (error && !['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'EPIPE'].includes(error.code)) console.error('play chat video failed:', error);
    });
  } catch (error) {
    console.error('play chat video failed:', error);
    return res.headersSent ? res.destroy() : res.status(500).json({ success: false, message: 'Unable to open the video.' });
  }
}

router.get('/conversations/:phone/attachments/:id', authorizeConversation, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: 'Invalid attachment.' });
  try {
    const filter = getConversationFilter(req);
    const [rows] = await db.query(
      `SELECT attachment_name, attachment_type, attachment_key, attachment_data FROM support_messages
       WHERE id = ? AND ${filter.sql} AND ${retentionFilter} AND (attachment_key IS NOT NULL OR attachment_data IS NOT NULL)`, [id, ...filter.params],
    );
    // Files sent before attachments moved out of the database are still read from attachment_data.
    const data = rows[0] ? (rows[0].attachment_key ? await readChatAttachment(rows[0].attachment_key) : rows[0].attachment_data) : null;
    if (!data) return res.status(404).json({ success: false, message: 'Attachment not found.' });
    res.set({ 'Content-Type': rows[0].attachment_type, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].attachment_name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return res.send(data);
  } catch (error) {
    console.error('download support attachment failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to download attachment.' });
  }
});

router.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Attachments must be 50 MB or smaller.' });
  }
  return next(error);
});

// Deletes messages (and their files) older than KEEP_DAYS, 500 at a time. A file is removed
// before its row, so a failure leaves the row to be retried next hour rather than an orphan file.
async function deleteExpiredMessages() {
  let rows;
  do {
    [rows] = await db.query(
      `SELECT id, attachment_key AS attachmentKey FROM support_messages
       WHERE created_at < DATE_SUB(NOW(), INTERVAL ${KEEP_DAYS} DAY) ORDER BY id LIMIT 500`,
    );
    if (!rows.length) return;
    for (const row of rows) {
      if (row.attachmentKey) await removeChatAttachment(row.attachmentKey);
    }
    await db.query('DELETE FROM support_messages WHERE id IN (?)', [rows.map((row) => row.id)]);
  } while (rows.length === 500);
}

function startChatRetention() {
  let running = false;
  const clean = async () => {
    if (running) return;
    running = true;
    try {
      await deleteExpiredMessages();
    } catch (error) {
      console.error('support chat retention failed:', error);
    } finally {
      running = false;
    }
  };
  clean();
  const timer = setInterval(clean, 60 * 60 * 1000);
  timer.unref();
}

// Open chats of this player show the change at once.
const chatChanged = (phone, gameRoomId) => events.emit('message', `customer:${phone}`, Number(gameRoomId));

module.exports = { router, chatChanged, startChatRetention, deleteExpiredMessages, validateFile, chatFileType, playVideo };

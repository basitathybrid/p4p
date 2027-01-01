const db = require('./db');
const crypto = require('crypto');
const { easternDateString } = require('./easternTime');
const { roomIdFromPayload, toRoomId } = require('./gameRooms');

const SUPPORTED_ROLES = new Set(['customer', 'supervisor', 'basic']);

function normalizeRecipient(role, id) {
  const recipientRole = String(role || '').trim().toLowerCase();
  const recipientId = String(id ?? '').trim();

  if (!SUPPORTED_ROLES.has(recipientRole) || !recipientId) {
    return null;
  }

  return { recipientRole, recipientId };
}

function mapNotification(row) {
  let metadata = null;
  if (row.metadata) {
    try {
      metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata;
    } catch (error) {
      console.error('Unable to parse notification metadata:', error);
    }
  }

  if (metadata?.kind === 'signup') {
    const status = metadata.superseded ? 'superseded' : row.application_status || 'unavailable';
    metadata = { ...metadata, approvalStatus: status };
  }

  return {
    id: Number(row.id),
    title: row.title,
    message: row.message,
    type: row.notification_type,
    eventKey: row.event_key,
    actionUrl: row.action_url,
    metadata,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

// Tells the active supervisors of one game room. gameRoomId is required so news about one
// room's players never reaches another room's supervisors. The platform owner sees it while
// that room is open. `assigned`: supervisors of other rooms who help in this one hear of it too. Their bell
// is their own room's, so the alert goes there and names the room.
async function notifySupervisors({ connection = db, gameRoomId, title, message, eventKey, actionUrl, metadata, assigned = false }) {
  if (!Number.isSafeInteger(Number(gameRoomId)) || Number(gameRoomId) < 1) {
    throw new Error('notifySupervisors needs the game room to notify.');
  }
  await connection.query(
    `INSERT INTO notifications
       (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'supervisor', CAST(id AS CHAR), ?, ?, 'info', ?, ?, ?, ?
     FROM supervisors WHERE is_active = 1 AND (game_room_id = ? OR is_platform_owner = 1)`,
    [title, message, eventKey, actionUrl, JSON.stringify(metadata), Number(gameRoomId), Number(gameRoomId)],
  );
  if (!assigned) return;
  await connection.query(
    `INSERT INTO notifications
       (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'supervisor', CAST(person.id AS CHAR), LEFT(CONCAT(?, ' · ', room.name), 255), ?, 'info', ?, ?, ?, person.game_room_id
     FROM supervisor_rooms helps JOIN supervisors person ON person.id = helps.supervisor_id JOIN game_rooms room ON room.id = helps.game_room_id
     WHERE helps.game_room_id = ? AND person.is_active = 1 AND person.is_platform_owner = 0 AND person.game_room_id <> helps.game_room_id`,
    [title, message, eventKey, actionUrl, JSON.stringify({ ...metadata, roomId: Number(gameRoomId) }), Number(gameRoomId)],
  );
}

// Tells only the platform owner: about the platform itself, not about one room's players. The
// alert is kept in their own game room.
async function notifyPlatformOwner({ connection = db, title, message, eventKey, actionUrl, metadata }) {
  await connection.query(
    `INSERT INTO notifications
       (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     SELECT 'supervisor', CAST(id AS CHAR), ?, ?, 'info', ?, ?, ?, game_room_id
     FROM supervisors WHERE is_active = 1 AND is_platform_owner = 1`,
    [title, message, eventKey, actionUrl, JSON.stringify(metadata)],
  );
}

// A sign-up (or a request to join another room) waiting for that room's supervisors.
async function notifySignupPending(connection, phone, gameRoomId) {
  await connection.query(
    `UPDATE notifications SET metadata = JSON_SET(metadata, '$.superseded', true)
     WHERE recipient_role = 'supervisor' AND COALESCE(JSON_EXTRACT(metadata, '$.roomId'), game_room_id) = ?
       AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.kind')) = 'signup'
       AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?`,
    [gameRoomId, phone],
  );
  await notifySupervisors({
    connection,
    gameRoomId,
    assigned: true,
    title: 'New player sign-up',
    message: 'New player sign-up is pending approval.',
    eventKey: `signup:${phone}:${crypto.randomUUID()}`,
    actionUrl: `/supervisor/approvals?application=${encodeURIComponent(phone)}&room=${gameRoomId}#pending-applications`,
    metadata: { kind: 'signup', phone, actionLabel: 'Open pending sign-ups' },
  });
}

async function notifyMissionChange(connection, actor, mission, change) {
  const actorName = String(actor.name || actor.username || 'Supervisor').trim();
  await notifySupervisors({
    connection,
    gameRoomId: roomIdFromPayload(actor),
    title: 'Daily Mission settings updated',
    message: `Daily Mission: ${mission.title} (${change}) by ${actorName}.`,
    eventKey: `mission-settings:${crypto.randomUUID()}`,
    actionUrl: '/supervisor/missions',
    metadata: { kind: 'mission_settings', section: 'Daily Mission', actor: actorName, missionId: mission.id, actionLabel: 'View updated settings' },
  });
}

async function createNotification({
  recipientRole,
  recipientId,
  title,
  message,
  type = 'info',
  eventKey = null,
  actionUrl = null,
  metadata = null,
  connection = db,
  gameRoomId,
}) {
  const recipient = normalizeRecipient(recipientRole, recipientId);
  // A player can be in several rooms, so every notice names the room it is about.
  const roomId = toRoomId(gameRoomId);
  if (!roomId) throw new Error('createNotification needs the game room it is about.');
  const normalizedTitle = String(title || '').trim();
  const normalizedMessage = String(message || '').trim();

  if (!recipient || !normalizedTitle || !normalizedMessage) {
    throw new Error('Notification recipient, title, and message are required.');
  }

  const [result] = await connection.query(
    `INSERT INTO notifications
      (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
    [
      recipient.recipientRole,
      recipient.recipientId,
      normalizedTitle,
      normalizedMessage,
      String(type || 'info').trim().slice(0, 32) || 'info',
      eventKey ? String(eventKey).slice(0, 128) : null,
      actionUrl ? String(actionUrl).slice(0, 512) : null,
      metadata == null ? null : JSON.stringify(metadata),
      roomId,
    ],
  );

  // FOR UPDATE reads the row as it is now. A plain read shows what was there when the transaction
  // began, so a notice that another request made in the meantime would be missing. The insert
  // above already holds this row, so nobody waits for longer.
  const [rows] = await connection.query('SELECT * FROM notifications WHERE id = ? FOR UPDATE', [result.insertId]);
  return mapNotification(rows[0]);
}

async function createTierChangeNotification({
  connection = db,
  phone,
  gameRoomId,
  previousTier,
  newTier,
  effectiveDate = easternDateString(),
}) {
  if (!previousTier || !newTier || previousTier === newTier) return null;

  const upgraded = Number({ Bronze: 0, Silver: 1, Gold: 2, Diamond: 3 }[newTier])
    > Number({ Bronze: 0, Silver: 1, Gold: 2, Diamond: 3 }[previousTier]);
  const dateLabel = new Date(`${effectiveDate}T00:00:00`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return createNotification({
    connection,
    gameRoomId,
    recipientRole: 'customer',
    recipientId: phone,
    title: upgraded ? 'Tier upgraded' : 'Tier changed',
    message: upgraded
      ? `Your tier has been upgraded to ${newTier}. Congratulations!`
      : `Your tier has changed to ${newTier}. View your current tier details.`,
    type: upgraded ? 'success' : 'info',
    eventKey: `tier-change:${phone}:${previousTier}:${newTier}:${effectiveDate}`,
    actionUrl: '/customer',
    metadata: {
      previousTier,
      newTier,
      effectiveDate,
      effectiveDateLabel: dateLabel,
      actionLabel: upgraded ? 'View tier benefits' : 'View tier details',
    },
  });
}

// Notices are read in the room the person is signed in to: a player in two rooms sees each
// room's own notices there.
function requireRoom(gameRoomId) {
  const roomId = toRoomId(gameRoomId);
  if (!roomId) throw new Error('Notifications are read in one game room.');
  return roomId;
}

async function listNotifications(role, id, { limit = 30, unreadOnly = false, gameRoomId } = {}) {
  const recipient = normalizeRecipient(role, id);
  if (!recipient) throw new Error('Valid notification recipient is required.');
  const roomId = requireRoom(gameRoomId);

  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const supervisor = recipient.recipientRole === 'supervisor';
  const pendingSignup = `a.status = 'pending_review'
       AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.superseded')), 'false') <> 'true'`;
  const recentFilter = supervisor
    ? ` AND ((${pendingSignup}) OR n.id IN (
        SELECT recent.id FROM (
          SELECT id FROM notifications WHERE recipient_role = ? AND recipient_id = ? AND game_room_id = ?${unreadOnly ? ' AND read_at IS NULL' : ''}
          ORDER BY created_at DESC, id DESC LIMIT ?
        ) recent
      ))`
    : '';
  const [rows] = await db.query(
    `SELECT n.id, n.title, n.message, n.notification_type, n.event_key, n.action_url, n.metadata, n.read_at, n.created_at
     ${supervisor ? ', a.status AS application_status' : ''}
     FROM notifications n
     ${supervisor ? `LEFT JOIN applications a ON JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.kind')) = 'signup'
       AND a.phone = JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.phone')) AND a.game_room_id = n.game_room_id` : ''}
     WHERE n.recipient_role = ? AND n.recipient_id = ? AND n.game_room_id = ?${unreadOnly ? ' AND n.read_at IS NULL' : ''}${recentFilter}
     ORDER BY ${supervisor ? `(CASE WHEN ${pendingSignup} THEN 0 ELSE 1 END), ` : ''}n.created_at DESC, n.id DESC
     ${supervisor ? '' : 'LIMIT ?'}`,
    supervisor
      ? [recipient.recipientRole, recipient.recipientId, roomId, recipient.recipientRole, recipient.recipientId, roomId, safeLimit]
      : [recipient.recipientRole, recipient.recipientId, roomId, safeLimit],
  );
  return rows.map(mapNotification);
}

async function getUnreadCount(role, id, gameRoomId) {
  const recipient = normalizeRecipient(role, id);
  if (!recipient) throw new Error('Valid notification recipient is required.');
  const roomId = requireRoom(gameRoomId);

  const [rows] = await db.query(
    `SELECT COUNT(*) AS count FROM notifications
     WHERE recipient_role = ? AND recipient_id = ? AND game_room_id = ? AND read_at IS NULL`,
    [recipient.recipientRole, recipient.recipientId, roomId],
  );
  return Number(rows[0].count);
}

async function markNotificationRead(id, role, recipientId, gameRoomId) {
  const recipient = normalizeRecipient(role, recipientId);
  if (!recipient) throw new Error('Valid notification recipient is required.');
  const roomId = requireRoom(gameRoomId);

  const [result] = await db.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
     WHERE id = ? AND recipient_role = ? AND recipient_id = ? AND game_room_id = ?`,
    [id, recipient.recipientRole, recipient.recipientId, roomId],
  );
  return result.affectedRows > 0;
}

async function markAllNotificationsRead(role, recipientId, gameRoomId) {
  const recipient = normalizeRecipient(role, recipientId);
  if (!recipient) throw new Error('Valid notification recipient is required.');
  const roomId = requireRoom(gameRoomId);

  const [result] = await db.query(
    `UPDATE notifications SET read_at = CURRENT_TIMESTAMP
     WHERE recipient_role = ? AND recipient_id = ? AND game_room_id = ? AND read_at IS NULL`,
    [recipient.recipientRole, recipient.recipientId, roomId],
  );
  return result.affectedRows;
}

function recipientFromUser(user) {
  if (!user?.role) return null;
  return normalizeRecipient(user.role, user.role === 'customer' ? user.phone : user.id);
}

module.exports = {
  createNotification,
  notifySupervisors,
  notifyPlatformOwner,
  notifySignupPending,
  notifyMissionChange,
  createTierChangeNotification,
  listNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  recipientFromUser,
};

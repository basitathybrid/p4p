// Staff's bell: an alert that asks for something (a new player, a claim, a report) counts as read
// once there is nothing left to do, however it was done: from the alert, from the menu, by another
// supervisor, or because the player took it back. Alerts that only tell something stay unread.
const db = require('./db');

const idOf = (row, field) => Number(row.metadata?.[field]) || 0;

// What an alert waits for, by its kind: the value it is about, and which of those values are still open.
const TASKS = {
  players: {
    // Supervisors who help in another room get its alerts in their own one: metadata.roomId names the player's.
    value: (row) => row.metadata?.phone && `${row.metadata.phone}@${row.metadata.roomId || row.roomId}`,
    open: "SELECT CONCAT(phone, '@', game_room_id) AS value FROM applications WHERE ? > 0 AND CONCAT(phone, '@', game_room_id) IN (?) AND status = 'pending_review' AND left_at IS NULL",
  },
  claims: {
    // Supervisors who help in another room get its alerts in their own one, so the room is not asked here.
    value: (row) => idOf(row, 'requestId'),
    open: "SELECT id AS value FROM game_credit_requests WHERE ? > 0 AND id IN (?) AND status = 'pending'",
  },
  accounts: {
    value: (row) => idOf(row, 'requestId'),
    // As with the claims: the alert can be about a room the supervisor helps in.
    open: "SELECT id AS value FROM game_account_requests WHERE ? > 0 AND id IN (?) AND status = 'pending'",
  },
  ids: {
    value: (row) => row.metadata?.phone,
    open: "SELECT customer_phone AS value FROM birthday_verifications WHERE game_room_id = ? AND customer_phone IN (?) AND status = 'pending'",
  },
  birthdays: {
    value: (row) => row.metadata?.date,
    open: "SELECT DATE_FORMAT(birthday_date, '%Y-%m-%d') AS value FROM birthday_freeplay_grants WHERE game_room_id = ? AND birthday_date IN (?) AND status = 'pending'",
  },
  referrals: {
    value: (row) => idOf(row, 'referralId'),
    open: "SELECT id AS value FROM referrals WHERE game_room_id = ? AND id IN (?) AND status = 'waiting' AND qualified_at_utc IS NOT NULL",
  },
  posts: {
    value: (row) => idOf(row, 'postId'),
    open: "SELECT id AS value FROM feed_posts WHERE game_room_id = ? AND id IN (?) AND status = 'pending' AND deleted_at IS NULL",
  },
  postReports: {
    value: (row) => idOf(row, 'targetId'),
    open: `SELECT r.target_id AS value FROM feed_reports r JOIN feed_posts p ON p.id = r.target_id
      WHERE p.game_room_id = ? AND r.target_type = 'post' AND r.target_id IN (?) AND r.resolved_at IS NULL`,
  },
  commentReports: {
    value: (row) => idOf(row, 'targetId'),
    open: `SELECT r.target_id AS value FROM feed_reports r JOIN feed_comments c ON c.id = r.target_id
      WHERE c.game_room_id = ? AND r.target_type = 'comment' AND r.target_id IN (?) AND r.resolved_at IS NULL`,
  },
  loungeReports: {
    value: (row) => idOf(row, 'messageId'),
    open: `SELECT r.message_id AS value FROM lounge_reports r JOIN lounge_messages m ON m.id = r.message_id
      WHERE m.game_room_id = ? AND r.message_id IN (?) AND r.status = 'open'`,
  },
  promos: {
    value: (row) => Number(row.eventKey.split(':')[1]) || 0,
    open: "SELECT run_id AS value FROM promo_awards WHERE game_room_id = ? AND run_id IN (?) AND status = 'waiting'",
  },
  phones: {
    value: (row) => idOf(row, 'requestId'),
    open: "SELECT id AS value FROM player_phone_changes WHERE asked_room_id = ? AND id IN (?) AND status = 'pending'",
  },
  helps: {
    value: (row) => idOf(row, 'helpId'),
    open: "SELECT id AS value FROM chat_help_requests WHERE ? > 0 AND id IN (?) AND status = 'open'",
  },
  explanations: {
    value: (row) => idOf(row, 'helpId'),
    open: 'SELECT id AS value FROM chat_help_requests WHERE ? > 0 AND id IN (?) AND explain_asked_at IS NOT NULL AND explained_at IS NULL',
  },
  internetNumbers: {
    value: () => 1,
    open: `SELECT 1 AS value FROM applications a JOIN phone_kinds k ON k.number = a.phone AND k.line_type = 'nonFixedVoip'
      LEFT JOIN internet_numbers n ON n.phone = a.phone AND n.game_room_id = a.game_room_id
      WHERE a.game_room_id = ? AND 1 IN (?) AND a.status IN ('approved', 'pending_review') AND a.left_at IS NULL AND n.kept_at_utc IS NULL LIMIT 1`,
  },
  // Asked of the platform owner, so not tied to the room the alert is in.
  gamerooms: {
    value: (row) => idOf(row, 'requestId'),
    open: "SELECT id AS value FROM gameroom_requests WHERE ? > 0 AND id IN (?) AND status = 'pending'",
  },
  features: {
    value: (row) => idOf(row, 'requestId'),
    open: "SELECT id AS value FROM feature_requests WHERE ? > 0 AND id IN (?) AND status = 'new'",
  },
};

const BY_KIND = {
  signup: 'players', player_details: 'players', game_credit: 'claims', game_account: 'accounts', birthday_id: 'ids',
  birthday_freeplay_day: 'birthdays', referral: 'referrals', feed_pending: 'posts', phone_change: 'phones', lounge_report: 'loungeReports', chat_help: 'helps', explain_report: 'explanations',
  gameroom_request: 'gamerooms', internet_numbers: 'internetNumbers', feature_request: 'features',
};

// Pure: the task an alert asks for, or null for one that only tells something.
function taskOf({ metadata, eventKey }) {
  const kind = metadata?.kind;
  if (kind === 'feed_report') return metadata.targetType === 'comment' ? 'commentReports' : 'postReports';
  if (String(eventKey || '').startsWith('promo-approve:')) return 'promos';
  return BY_KIND[kind] || null;
}

function readJson(value) {
  if (typeof value !== 'string') return value || null;
  try { return JSON.parse(value); } catch { return null; }
}

// Reads first and then changes only the finished alerts, so it never holds up someone's approval.
async function clearDoneTasks(supervisorId, gameRoomId) {
  const [rows] = await db.query(
    `SELECT id, event_key AS eventKey, metadata, game_room_id AS roomId FROM notifications
     WHERE recipient_role = 'supervisor' AND recipient_id = ? AND game_room_id = ? AND read_at IS NULL`,
    [String(supervisorId), gameRoomId],
  );
  const groups = new Map();
  for (const row of rows) {
    const alert = { ...row, metadata: readJson(row.metadata) };
    const task = taskOf(alert);
    if (task) groups.set(task, [...(groups.get(task) || []), alert]);
  }
  const done = [];
  await Promise.all([...groups].map(async ([task, alerts]) => {
    const { value, open } = TASKS[task];
    const values = [...new Set(alerts.map(value).filter(Boolean).map(String))];
    if (!values.length) return;
    const [found] = await db.query(open, [gameRoomId, values]);
    const stillOpen = new Set(found.map((row) => String(row.value)));
    for (const alert of alerts) {
      // An older alert of someone who signed up again has a newer one in its place.
      if (value(alert) && (alert.metadata?.superseded || !stillOpen.has(String(value(alert))))) done.push(alert.id);
    }
  }));
  if (done.length) await db.query('UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id IN (?) AND read_at IS NULL', [done]);
  return done.length;
}

module.exports = { clearDoneTasks, taskOf };

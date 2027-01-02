// Notifications on a supervisor's or basic user's phone or computer, also while Play4Perks is closed.
// Basic users (also the messenger-only ones) get the chat messages of their own room, nothing else.
//
// Each supervisor switches them on per device, and chooses there which kinds to get and in which
// hours to be left alone. They are the same alerts as under the bell, plus messages in the chat,
// and only from game rooms the supervisor works in. What was answered in the meantime (by a
// colleague, or during the quiet hours) is not sent any more. Names, phone numbers and amounts are
// never in a message: it can be read on a locked phone.
const express = require('express');
const db = require('./db');
const webPush = require('./webPush');
const { requireBasicUserAuth, requireSupervisorAuth } = require('./auth');
const { hash, claim, deliver, usedElsewhere, answer, refuse } = require('./pushTools');

// Each kind of staff account has its own list of devices. `mark` starts its keys in push_log.
const SUPERVISORS = { table: 'staff_push_subscriptions', idColumn: 'supervisor_id', home: '/supervisor', mark: 's', requireAuth: requireSupervisorAuth, welcome: 'You will hear here when something needs you.' };
const BASIC_USERS = { table: 'basic_push_subscriptions', idColumn: 'basic_user_id', home: '/basic-user/chat', mark: 'b', requireAuth: requireBasicUserAuth, welcome: 'You will hear here when a player writes in the chat.' };
const MAX_DEVICES = 10; // per account; the oldest goes
const LOOK_BACK_HOURS = 24; // also what waited during the quiet hours
const CHAT_WAIT_SECONDS = 15; // someone may be reading it already
const CHAT_REPEAT_MINUTES = 10; // one message per conversation in this time

// ---------- Rules (pure) ----------

const KINDS = {
  players: { events: /^(signup|player-details):/, one: 'new player', many: 'new players', url: '/supervisor/approvals' },
  claims: { events: /^game-credit:new:/, one: 'claim', many: 'claims', url: '/supervisor/game-credit?tab=requests' },
  accounts: { events: /^game-account:new:/, one: 'game account request', many: 'game account requests', url: '/supervisor/game-accounts' },
  chat: { events: null, one: 'chat message', many: 'chat messages', url: '/supervisor/chat' },
  help: { events: /^chat-help:new:/, one: 'call for a manager', many: 'calls for a manager', url: '/supervisor/chat' },
  explain: { events: /^chat-help:explain:/, one: 'explanation to write', many: 'explanations to write', url: '/supervisor/incident-reports' },
  incidents: { events: /^chat-help:(report|explained):/, one: 'incident report', many: 'incident reports', url: '/supervisor/incident-reports' },
  birthday: { events: /^birthday-(freeplay-day|id|id-check):/, one: 'birthday', many: 'birthdays', url: '/supervisor/birthday-freeplay' },
  referrals: { events: /^referral:\d+:approve:/, one: 'referral bonus', many: 'referral bonuses', url: '/supervisor/referrals' },
  phones: { events: /^phone-change:new:/, one: 'phone number to approve', many: 'phone numbers to approve', url: '/supervisor/approvals' },
  // Only the platform owner gets these alerts.
  gamerooms: { events: /^gameroom-request:new:/, one: 'gameroom request', many: 'gameroom requests', url: '/supervisor/features' },
  features: { events: /^feature-request:new:/, one: 'feature request', many: 'feature requests', url: '/supervisor/feature-requests' },
};
const KIND_NAMES = Object.keys(KINDS);
const kindOf = (eventKey) => KIND_NAMES.find((kind) => KINDS[kind].events?.test(eventKey || '')) || null;

const isHour = (value) => Number.isInteger(value) && value >= 0 && value <= 23;

function hourIn(timeZone, now) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
}

// From 22 to 7 goes past midnight; from 9 to 17 does not.
function isQuietFor({ quietFrom, quietTo, timeZone }, now) {
  if (quietFrom == null || quietTo == null) return false;
  const hour = hourIn(timeZone, now);
  return quietFrom < quietTo ? hour >= quietFrom && hour < quietTo : hour >= quietFrom || hour < quietTo;
}

// The choices from the form, or null when something is wrong with them.
function readChoices({ off, quiet, timeZone } = {}) {
  if (!Array.isArray(off) || off.some((kind) => !KIND_NAMES.includes(kind))) return null;
  if (quiet !== null && !(isHour(quiet?.from) && isHour(quiet?.to) && quiet.from !== quiet.to)) return null;
  if (typeof timeZone !== 'string' || timeZone.length > 64) return null;
  try { hourIn(timeZone, new Date()); } catch { return null; }
  return { off: KIND_NAMES.filter((kind) => off.includes(kind)), quiet: quiet && { from: quiet.from, to: quiet.to }, timeZone };
}

const ownPage = (url) => (/^\/(?:supervisor|basic-user)(?:[/?#]|$)/.test(url || '') ? url : '/supervisor');

// One message for everything that is waiting in one room. items: [{ kind, title, url, tag }]
function staffMessage(items, room) {
  const where = room ? ` (${room})` : '';
  if (items.length === 1) return { title: items[0].title, body: `Tap to open it in Play4Perks.${where}`, url: ownPage(items[0].url), tag: items[0].tag };
  const kinds = KIND_NAMES.map((kind) => [kind, items.filter((item) => item.kind === kind).length]).filter(([, number]) => number);
  return {
    title: `${items.length} new things for you`,
    body: `${kinds.map(([kind, number]) => `${number} ${number === 1 ? KINDS[kind].one : KINDS[kind].many}`).join(' · ')}${where}`,
    url: kinds.length > 1 ? '/supervisor' : kinds[0][0] === 'chat' ? ownPage(items[0].url) : KINDS[kinds[0][0]].url,
    tag: items[0].tag,
  };
}

// ---------- Sending ----------

async function loadDevices(staff) {
  // Basic users only hear of chat messages, so only those who may open the chat.
  const [people, isOwner, may] = staff === SUPERVISORS
    ? ['supervisors', 's.is_platform_owner', ''] : ['basic_users', '0', " AND (s.access_areas IS NULL OR FIND_IN_SET('chat', s.access_areas))"];
  const [rows] = await db.query(
    `SELECT d.id, d.${staff.idColumn} AS staffId, d.endpoint, d.p256dh, d.auth, d.off_kinds AS offKinds, d.quiet_from AS quietFrom, d.quiet_to AS quietTo,
       d.time_zone AS timeZone, UNIX_TIMESTAMP(d.created_at) AS since, s.game_room_id AS roomId, ${isOwner} AS isOwner
     FROM ${staff.table} d JOIN ${people} s ON s.id = d.${staff.idColumn} AND s.is_active = 1${may} WHERE d.active = 1`,
  );
  // The rooms a supervisor helps in besides their own: chats there are theirs too.
  const [helps] = staff === SUPERVISORS && rows.length ? await db.query('SELECT supervisor_id AS id, game_room_id AS roomId FROM supervisor_rooms') : [[]];
  const roomsOf = (id) => helps.filter((row) => Number(row.id) === Number(id)).map((row) => Number(row.roomId));
  return rows.map((row) => ({ ...row, staff, helpsIn: roomsOf(row.staffId), off: String(row.offKinds).split(','), since: Number(row.since), roomId: Number(row.roomId), isOwner: Boolean(Number(row.isOwner)) }));
}

// The alerts under the bell that nobody has dealt with yet.
async function openNotices(supervisorIds) {
  if (!supervisorIds.length) return [];
  const [rows] = await db.query(
    `SELECT n.id, n.recipient_id AS supervisorId, n.title, n.event_key AS eventKey, n.action_url AS url, n.game_room_id AS roomId, COALESCE(JSON_EXTRACT(n.metadata, '$.roomId'), n.game_room_id) AS aboutRoom, UNIX_TIMESTAMP(n.created_at) AS at,
       JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.phone')) AS phone, JSON_EXTRACT(n.metadata, '$.requestId') AS requestId, JSON_EXTRACT(n.metadata, '$.referralId') AS referralId,
       JSON_EXTRACT(n.metadata, '$.helpId') AS helpId
     FROM notifications n JOIN game_rooms r ON r.id = n.game_room_id AND r.is_active = 1
     WHERE n.recipient_role = 'supervisor' AND n.recipient_id IN (?) AND n.read_at IS NULL AND n.created_at >= NOW() - INTERVAL ? HOUR
     ORDER BY n.id LIMIT 5000`,
    [supervisorIds.map(String), LOOK_BACK_HOURS],
  );
  const notices = rows.map((row) => ({ ...row, kind: kindOf(row.eventKey), roomId: Number(row.roomId), at: Number(row.at) })).filter((row) => row.kind);
  const waiting = async (kind, field, sql) => {
    const values = [...new Set(notices.filter((notice) => notice.kind === kind).map((notice) => notice[field]).filter((value) => value != null).map(String))];
    if (!values.length) return new Set();
    const [found] = await db.query(sql, [values]);
    return new Set(found.map((row) => String(row.value)));
  };
  const [players, claims, accounts, referrals, phones, helps, explanations] = await Promise.all([
    waiting('players', 'phone', "SELECT CONCAT(phone, '@', game_room_id) AS value FROM applications WHERE phone IN (?) AND status = 'pending_review' AND left_at IS NULL"),
    waiting('claims', 'requestId', "SELECT id AS value FROM game_credit_requests WHERE id IN (?) AND status = 'pending'"),
    waiting('accounts', 'requestId', "SELECT id AS value FROM game_account_requests WHERE id IN (?) AND status = 'pending'"),
    waiting('referrals', 'referralId', "SELECT id AS value FROM referrals WHERE id IN (?) AND status = 'waiting' AND qualified_at_utc IS NOT NULL"),
    waiting('phones', 'requestId', "SELECT id AS value FROM player_phone_changes WHERE id IN (?) AND status = 'pending'"),
    waiting('help', 'helpId', "SELECT id AS value FROM chat_help_requests WHERE id IN (?) AND status = 'open'"),
    waiting('explain', 'helpId', 'SELECT id AS value FROM chat_help_requests WHERE id IN (?) AND explain_asked_at IS NOT NULL AND explained_at IS NULL'),
  ]);
  return notices.filter((notice) => {
    if (notice.kind === 'players') return players.has(`${notice.phone}@${notice.aboutRoom}`);
    if (notice.kind === 'claims') return claims.has(String(notice.requestId));
    if (notice.kind === 'accounts') return accounts.has(String(notice.requestId));
    if (notice.kind === 'help') return helps.has(String(notice.helpId));
    if (notice.kind === 'explain') return explanations.has(String(notice.helpId));
    if (notice.kind === 'phones') return phones.has(String(notice.requestId));
    return notice.kind !== 'referrals' || referrals.has(String(notice.referralId));
  });
}

// Conversations with a message from a player or visitor that no staff member has read.
async function openChats() {
  const [rows] = await db.query(
    `SELECT m.game_room_id AS roomId, COALESCE(m.customer_phone, m.anonymous_session_id) AS conversation, UNIX_TIMESTAMP(MAX(m.created_at)) AS at
     FROM support_messages m JOIN game_rooms r ON r.id = m.game_room_id AND r.is_active = 1
     WHERE m.sender_role IN ('customer', 'anonymous') AND m.read_at IS NULL
       AND m.created_at BETWEEN NOW() - INTERVAL ? HOUR AND NOW() - INTERVAL ? SECOND
     GROUP BY m.game_room_id, COALESCE(m.customer_phone, m.anonymous_session_id)`,
    [LOOK_BACK_HOURS, CHAT_WAIT_SECONDS],
  );
  return rows.map((row) => {
    const at = Number(row.at);
    const id = `c:${hash(`${row.roomId}:${row.conversation}`).slice(0, 24)}`;
    return { kind: 'chat', title: 'New chat message 💬', url: KINDS.chat.url, roomId: Number(row.roomId), at, id: `${id}:${Math.floor(at / (CHAT_REPEAT_MINUTES * 60))}`, tag: id };
  });
}

async function staffNews(now, send) {
  const devices = (await Promise.all([SUPERVISORS, BASIC_USERS].map(loadDevices))).flat().filter((device) => !isQuietFor(device, now));
  if (!devices.length) return 0;
  const [notices, chats] = await Promise.all([openNotices([...new Set(devices.filter((device) => device.staff === SUPERVISORS).map((device) => device.staffId))]), openChats()]);
  const wanted = devices.flatMap((device) => [
    ...notices.filter((notice) => device.staff === SUPERVISORS && String(notice.supervisorId) === String(device.staffId)).map((notice) => ({ ...notice, id: `n:${notice.id}`, tag: `s-${notice.id}` })),
    ...chats.map((chat) => (device.staff === SUPERVISORS ? chat : { ...chat, url: device.staff.home })),
  ].filter((item) => item.at >= device.since && !device.off.includes(item.kind) && (device.isOwner || item.roomId === device.roomId || (item.kind === 'chat' && device.helpsIn.includes(item.roomId))))
    .map((item) => ({ device, item, key: `${device.staff.mark}:${device.id}:${item.id}` })));
  if (!wanted.length) return 0;
  const [done] = await db.query('SELECT push_key AS pushKey FROM push_log WHERE push_key IN (?)', [wanted.map((entry) => entry.key)]);
  const told = new Set(done.map((row) => row.pushKey));
  const groups = new Map();
  for (const { device, item, key } of wanted) {
    if (told.has(key) || !await claim(key)) continue;
    const group = `${device.staff.mark}${device.id}@${item.roomId}`;
    if (!groups.has(group)) groups.set(group, { device, roomId: item.roomId, items: [] });
    groups.get(group).items.push(item);
  }
  if (!groups.size) return 0;
  // Who hears from more than one room is told which one.
  const [rooms] = await db.query('SELECT id, name FROM game_rooms');
  const nameOf = (id) => rooms.find((room) => Number(room.id) === id)?.name || '';
  const jobsFor = (staff) => [...groups.values()].filter(({ device }) => device.staff === staff).map(({ device, roomId, items }) => ({
    device, message: staffMessage(items, (device.isOwner || device.helpsIn.length) && rooms.length > 1 ? nameOf(roomId) : ''),
  }));
  const sent = await Promise.all([SUPERVISORS, BASIC_USERS].map((staff) => deliver(jobsFor(staff), send, staff.table)));
  return sent[0] + sent[1];
}

// ---------- Their switches ----------

const OFF = { success: true, on: false, off: [], quiet: null };

function switches({ table, idColumn, home, requireAuth, welcome }) {
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireAuth, express.json({ limit: '4kb' }));

  router.get('/', (req, res) => res.json({ success: true, key: webPush.isReady() ? webPush.publicKey() : null }));

  // Asked when the app opens: is it on here, for this account? Signing in again wakes the device.
  router.post('/check', answer(async (req, res) => {
    if (!webPush.isPushAddress(req.body?.endpoint)) return res.json(OFF);
    const key = [hash(req.body.endpoint), req.user.id];
    await db.query(`UPDATE ${table} SET active = 1, created_at = NOW() WHERE endpoint_hash = ? AND ${idColumn} = ? AND active = 0`, key);
    const [[row]] = await db.query(`SELECT off_kinds, quiet_from, quiet_to FROM ${table} WHERE endpoint_hash = ? AND ${idColumn} = ?`, key);
    if (!row) return res.json(OFF);
    return res.json({
      success: true, on: true, off: row.off_kinds ? row.off_kinds.split(',') : [],
      quiet: row.quiet_from == null ? null : { from: Number(row.quiet_from), to: Number(row.quiet_to) },
    });
  }));

  router.put('/', answer(async (req, res) => {
    if (!webPush.isReady()) return refuse(res, 409, 'NOT_READY', 'Notifications are not available yet.');
    const { endpoint, p256dh, auth } = req.body || {};
    if (!webPush.isPushAddress(endpoint) || !webPush.areDeviceKeys(p256dh, auth)) return refuse(res, 400, 'VALIDATION_ERROR', 'This browser can’t get our notifications.');
    const choices = readChoices(req.body);
    if (!choices) return refuse(res, 400, 'VALIDATION_ERROR', 'Please check your choices and try again.');
    const [saved] = await db.query(
      `INSERT INTO ${table} (${idColumn}, endpoint_hash, endpoint, p256dh, auth, off_kinds, quiet_from, quiet_to, time_zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE created_at = IF(${idColumn} = VALUES(${idColumn}), created_at, NOW()), ${idColumn} = VALUES(${idColumn}), p256dh = VALUES(p256dh), auth = VALUES(auth),
         off_kinds = VALUES(off_kinds), quiet_from = VALUES(quiet_from), quiet_to = VALUES(quiet_to), time_zone = VALUES(time_zone), active = 1`,
      [req.user.id, hash(endpoint), endpoint, p256dh, auth, choices.off.join(','), choices.quiet?.from ?? null, choices.quiet?.to ?? null, choices.timeZone],
    );
    await db.query(
      `DELETE FROM ${table} WHERE ${idColumn} = ? AND id NOT IN (SELECT id FROM (SELECT id FROM ${table} WHERE ${idColumn} = ? ORDER BY id DESC LIMIT ${MAX_DEVICES}) newest)`,
      [req.user.id, req.user.id],
    );
    if (saved.affectedRows === 1) webPush.send({ endpoint, p256dh, auth }, { title: 'Notifications are on 🎉', body: welcome, url: home, tag: 'welcome' }).catch(() => {});
    return res.json({ success: true, on: true, off: choices.off, quiet: choices.quiet });
  }));

  router.post('/off', answer(async (req, res) => {
    await db.query(`DELETE FROM ${table} WHERE endpoint_hash = ? AND ${idColumn} = ?`, [hash(req.body?.endpoint), req.user.id]);
    return res.json({ success: true, on: false, keep: await usedElsewhere(req.body?.endpoint, table) });
  }));

  // Signed out: nothing arrives on this device until the same person signs in again.
  router.post('/pause', answer(async (req, res) => {
    await db.query(`UPDATE ${table} SET active = 0 WHERE endpoint_hash = ? AND ${idColumn} = ?`, [hash(req.body?.endpoint), req.user.id]);
    return res.json({ success: true });
  }));

  return router;
}

module.exports = { router: switches(SUPERVISORS), basicRouter: switches(BASIC_USERS), staffNews, kindOf, isQuietFor, readChoices, staffMessage };

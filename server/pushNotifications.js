// Notifications on the player's phone or computer, also while Play4Perks is closed.
//
// Players switch them on per device (push_subscriptions). Every few seconds a job looks for news:
//  - the player's own notices (the same ones as under the bell) and unread replies in the chat;
//  - a promo that was switched on, a happy hour that starts, and once a day the daily missions,
//    for players who also left "Promos and daily missions" on.
// It reads what is stored instead of being told, so nothing is sent for a change that was undone
// and nothing is lost when the server restarts. push_log holds what was sent, so each thing goes
// out once. No password, phone number or game login is ever in a message (see `privateText`).
const express = require('express');
const db = require('./db');
const webPush = require('./webPush');
const { requireCustomerAuth } = require('./auth');
const { accountsOf } = require('./disableRule');
const { featureOnSql } = require('./roomFeatures');
const { easternDateString, easternIso, missionDayString, toEasternWallTime } = require('./easternTime');
const { DEFAULTS, NAMES, nextHappyHour } = require('./promos');
const { timeLeft } = require('./commentRewards');
const { DEFAULTS: CONTEST_DEFAULTS, contestState } = require('./championshipState');
const { hash, claim, deliver, usedElsewhere, answer, refuse } = require('./pushTools');
const { staffNews } = require('./staffPush');

const JOB_SECONDS = 10;
const MAX_DEVICES = 10; // per player; the oldest goes
const LOOK_BACK_HOURS = 12;
const PROMO_LOOK_BACK_MINUTES = 30;
const PROMO_WAIT_SECONDS = 60; // time to undo a switch that was pressed by mistake
const PROMO_REPEAT_MINUTES = 60; // switched off and on again within the hour: no second message
const MISSIONS_HOUR = 12; // Eastern
const QUIET = { from: 22, to: 9 }; // Eastern; what the app does by itself waits until the morning

// ---------- Rules (pure) ----------

const easternHour = (now) => Number(toEasternWallTime(now.toISOString()).slice(11, 13));
const isQuiet = (now) => easternHour(now) >= QUIET.from || easternHour(now) < QUIET.to;

// The answer to something the player just did or asked for: also sent at night.
const RIGHT_AWAY = /^(game-credit|game-account|birthday-(verified|rejected|freeplay-given)|feed-review|comment-reward|promo|cashback|room-scan|passkey-added):/;
// Written when the player opens the app, so they are looking at it already.
const SEEN_ALREADY = /^daily-reward:/;

// Notices in which staff write their own words, or that name an account: only their title is sent.
function privateText({ eventKey, title, message }) {
  if (/^(game-credit|game-account):/.test(eventKey)) return { title, body: 'Tap to see it in Play4Perks.' };
  if (/^(birthday-rejected|feed-review|comment-reward):/.test(eventKey)) return { title, body: 'Tap to read more in Play4Perks.' };
  return { title, body: message };
}

const ownPage = (url) => (/^\/customer(?:[/?#]|$)/.test(url || '') ? url : '/customer');

// One message for a player, whatever number of notices is waiting.
function messageFor(notices, room) {
  const [first] = notices;
  const message = notices.length === 1
    ? { ...privateText(first), url: ownPage(first.actionUrl), tag: `n-${first.id}` }
    : { title: `${notices.length} new updates for you`, body: notices.slice(0, 3).map((notice) => notice.title).join(' · '), url: '/customer', tag: `n-${first.id}` };
  return room ? { ...message, body: `${message.body} (${room})` } : message;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const count = (value) => Number(value).toLocaleString('en-US');
const hourLabel = (hour) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`;
const hours = (rules) => `${hourLabel(rules.fromHour)} to ${hourLabel(rules.toHour)} ET`;
const earn = (rules) => `deposit $${count(rules.minDeposit)} or more and get ${count(rules.points)} points`;

function promoMessage(kind, rules, { live = false, today = false } = {}) {
  const title = rules.title || NAMES[kind];
  if (kind === 'first_players') return { title: `${title} 🎉`, body: `The first ${count(rules.players)} players: ${earn(rules)}.` };
  if (kind === 'login_bonus') return { title: `${title} 🎉`, body: `The first ${count(rules.players)} players who log in get ${count(rules.points)} points.` };
  if (live) return { title: `${title} is on now 🎉`, body: `Until ${hourLabel(rules.toHour)} ET: ${earn(rules)}.` };
  const days = today ? 'Today' : rules.days.length === 7 ? 'Every day' : rules.days.map((day) => DAYS[day]).join(', ');
  return { title: `${title} 🎉`, body: `${days}, ${hours(rules)}: ${earn(rules)}.` };
}

// ---------- Sending ----------

const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const DEVICE_SQL = 's.id, s.phone, s.endpoint, s.p256dh, s.auth';

// The names of the rooms, for players who are in more than one.
async function roomNames(phones) {
  if (!phones.length) return () => '';
  const [rows] = await db.query(
    `SELECT a.phone, r.id, r.name FROM applications a JOIN game_rooms r ON r.id = a.game_room_id
     WHERE a.phone IN (?) AND a.status = 'approved'`, [phones],
  );
  return (phone, roomId) => {
    const mine = rows.filter((row) => row.phone === phone);
    return mine.length > 1 ? mine.find((row) => Number(row.id) === Number(roomId))?.name || '' : '';
  };
}

async function ownNotices(now, send) {
  const [rows] = await db.query(
    `SELECT n.id, n.recipient_id AS phone, n.title, n.message, n.event_key AS eventKey, n.action_url AS actionUrl, n.game_room_id AS roomId
     FROM (SELECT phone, MIN(created_at) AS since FROM push_subscriptions WHERE active = 1 GROUP BY phone) p
     JOIN notifications n ON n.recipient_role = 'customer' AND n.recipient_id = p.phone AND n.read_at IS NULL
       AND n.created_at >= GREATEST(p.since, NOW() - INTERVAL ? HOUR)
     LEFT JOIN push_log l ON l.push_key = CONCAT('n:', n.id)
     WHERE l.push_key IS NULL ORDER BY n.id LIMIT 2000`, [LOOK_BACK_HOURS],
  );
  const quiet = isQuiet(now);
  const waiting = new Map();
  for (const row of rows) {
    const notice = { ...row, eventKey: row.eventKey || '' };
    if (SEEN_ALREADY.test(notice.eventKey) || (quiet && !RIGHT_AWAY.test(notice.eventKey))) continue;
    if (!await claim(`n:${notice.id}`)) continue;
    const key = `${notice.phone}@${notice.roomId}`;
    waiting.set(key, [...(waiting.get(key) || []), notice]);
  }
  if (!waiting.size) return 0;
  const phones = [...new Set([...waiting.values()].map(([notice]) => notice.phone))];
  const [devices] = await db.query(`SELECT ${DEVICE_SQL} FROM push_subscriptions s WHERE s.active = 1 AND s.phone IN (?)`, [phones]);
  const roomOf = await roomNames(phones);
  return deliver([...waiting.values()].flatMap((notices) => {
    const { phone, roomId } = notices[0];
    const message = messageFor(notices, roomOf(phone, roomId));
    return devices.filter((device) => device.phone === phone).map((device) => ({ device, message }));
  }), send);
}

// A reply from the staff that the player has not read after some seconds. Its words are not sent.
async function chatReplies(send) {
  const [rows] = await db.query(
    `SELECT m.customer_phone AS phone, MAX(m.id) AS id FROM support_messages m
     JOIN (SELECT DISTINCT phone FROM push_subscriptions WHERE active = 1) p ON p.phone = m.customer_phone
     WHERE m.sender_role IN ('supervisor', 'basic') AND m.read_at IS NULL
       AND m.created_at BETWEEN NOW() - INTERVAL 30 MINUTE AND NOW() - INTERVAL 15 SECOND
     GROUP BY m.customer_phone`,
  );
  const jobs = [];
  for (const row of rows) {
    if (!await claim(`chat:${row.id}`)) continue;
    const [devices] = await db.query(`SELECT ${DEVICE_SQL} FROM push_subscriptions s WHERE s.active = 1 AND s.phone = ?`, [row.phone]);
    jobs.push(...devices.map((device) => ({ device, message: { title: 'New message from our team 💬', body: 'Tap to read and answer it.', url: '/customer/chat', tag: 'chat' } })));
  }
  return deliver(jobs, send);
}

// Every device in the room whose player wants promos.
async function tellRoom(roomId, message, send, options) {
  const [devices] = await db.query(
    `SELECT ${DEVICE_SQL} FROM push_subscriptions s
     JOIN applications a ON a.phone = s.phone AND a.game_room_id = ? AND a.status = 'approved'
     WHERE s.active = 1 AND s.promos = 1`, [roomId],
  );
  const roomOf = await roomNames([...new Set(devices.map((device) => device.phone))]);
  // A bonus for opening the app is nothing for a disabled account; one for a deposit still is.
  const accounts = message.tag === 'promo-login_bonus' ? await accountsOf(roomId) : new Map();
  return deliver(devices.filter((device) => !accounts.get(device.phone)?.disabled).map((device) => {
    const room = roomOf(device.phone, roomId);
    return { device, options, message: room ? { ...message, body: `${message.body} (${room})` } : message };
  }), send);
}

async function promoNews(now, send) {
  const wallBefore = (seconds) => toEasternWallTime(new Date(now.getTime() - seconds * 1000).toISOString());
  let sent = 0;
  const [running] = await db.query(
    `SELECT p.game_room_id AS roomId, p.kind, p.rules, r.id AS runId, r.started_at >= ? AS isNew, r.started_at <= ? AS isSettled,
       EXISTS (SELECT 1 FROM promo_runs old JOIN push_log l ON l.push_key = CONCAT('promo:', old.id) AND l.sent_at > NOW() - INTERVAL ? MINUTE
         WHERE old.game_room_id = p.game_room_id AND old.kind = p.kind AND old.id <> r.id) AS toldAlready
     FROM promo_settings p JOIN promo_runs r ON r.id = p.run_id AND r.ended_at IS NULL
     WHERE p.enabled = 1 AND ${featureOnSql('p.game_room_id', 'promos')}`,
    [wallBefore(PROMO_LOOK_BACK_MINUTES * 60), wallBefore(PROMO_WAIT_SECONDS), PROMO_REPEAT_MINUTES],
  );
  const today = easternDateString(now);
  for (const { roomId, kind, runId, isNew, isSettled, toldAlready, rules: stored } of running) {
    if (!Number(isSettled)) continue;
    const rules = { ...DEFAULTS[kind], ...parseJson(stored) };
    const next = kind === 'happy_hour' ? nextHappyHour(rules, now) : null;
    const started = next?.live && now - new Date(next.startsAt) < PROMO_LOOK_BACK_MINUTES * 60000;
    const options = next?.live ? { seconds: Math.max(60, Math.round((new Date(next.endsAt) - now) / 1000)) } : undefined;
    const message = { ...promoMessage(kind, rules, { live: next?.live, today: next?.startsAt.slice(0, 10) === today && rules.lastDay === today }), url: '/customer/promos', tag: `promo-${kind}` };
    if (Number(isNew) && !(kind === 'happy_hour' && !next) && await claim(`promo:${runId}`)) {
      // Switched on in the middle of its hour: this message already says that it is on now.
      if (next?.live) await claim(`hour:${runId}:${today}`);
      if (!Number(toldAlready)) sent += await tellRoom(roomId, message, send, options);
    } else if (started && await claim(`hour:${runId}:${today}`)) {
      sent += await tellRoom(roomId, message, send, options);
    }
  }

  const [contests] = await db.query(
    `SELECT c.game_room_id AS roomId, c.rules, UNIX_TIMESTAMP(c.switched_on_utc) AS switchedOn FROM championships c
     WHERE c.enabled = 1 AND c.winner IS NULL AND c.switched_on_utc BETWEEN UTC_TIMESTAMP() - INTERVAL ? MINUTE AND UTC_TIMESTAMP() - INTERVAL ? SECOND
       AND ${featureOnSql('c.game_room_id', 'promos')}`,
    [PROMO_LOOK_BACK_MINUTES, PROMO_WAIT_SECONDS],
  );
  for (const { roomId, rules: stored, switchedOn } of contests) {
    const rules = { ...CONTEST_DEFAULTS, ...parseJson(stored) };
    const state = contestState(rules, now);
    if (state === 'over' || !await claim(`championship:${roomId}:${switchedOn}`)) continue;
    const from = new Date(`${rules.start}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
    sent += await tellRoom(roomId, { title: `Win a FREE ${rules.prizeName} 🏆`, body: `${state === 'soon' ? `From ${from}: invite` : 'Invite'} the most friends in our Referral Championship. No purchase necessary.`, url: '/customer/championship', tag: 'championship' }, send);
  }

  const [posts] = await db.query(
    `SELECT r.post_id AS postId, r.game_room_id AS roomId, r.amount_dollars AS amount, r.spots, TIMESTAMPDIFF(SECOND, NOW(), r.ends_at) AS secondsLeft FROM feed_comment_rewards r
     JOIN feed_posts p ON p.id = r.post_id AND p.status = 'approved' AND p.deleted_at IS NULL
     WHERE r.stopped_at IS NULL AND r.ends_at > NOW() AND r.created_at BETWEEN NOW() - INTERVAL ? MINUTE AND NOW() - INTERVAL ? SECOND
       AND ${featureOnSql('r.game_room_id', 'promos')} AND ${featureOnSql('r.game_room_id', 'community_feed')}`,
    [PROMO_LOOK_BACK_MINUTES, PROMO_WAIT_SECONDS],
  );
  for (const post of posts) {
    if (!await claim(`comment:${post.postId}`)) continue;
    const who = Number(post.spots) === 1 ? 'The first player' : `The first ${count(post.spots)} players`;
    sent += await tellRoom(post.roomId, { title: `Comment and get $${post.amount} 🎉`, body: `${who} to comment on our new post get it in points.${post.secondsLeft < 86400 ? ` Ends in ${timeLeft(Number(post.secondsLeft))}.` : ''}`, url: `/customer/feed/${post.postId}`, tag: `comment-${post.postId}` }, send);
  }
  return sent;
}

// Once a day, to players who have not opened the app since the missions started again at 5 AM.
async function missionReminder(now, send) {
  if (easternHour(now) !== MISSIONS_HOUR || !await claim(`missions:${missionDayString(now)}`)) return 0;
  const [found] = await db.query(
    `SELECT ${DEVICE_SQL} FROM push_subscriptions s
     WHERE s.active = 1 AND s.promos = 1
       AND NOT EXISTS (SELECT 1 FROM customer_login_days d WHERE d.phone = s.phone AND d.activity_date = ?)
       AND EXISTS (SELECT 1 FROM applications a JOIN daily_missions m ON m.game_room_id = a.game_room_id AND m.status = 'Active' AND m.deleted_at IS NULL
         WHERE a.phone = s.phone AND a.status = 'approved' AND ${featureOnSql('a.game_room_id', 'daily_missions')})`,
    [missionDayString(now)],
  );
  // Not to somebody whose account is disabled in every room they play in.
  const open = new Set();
  const [rooms] = await db.query('SELECT id FROM game_rooms WHERE is_active = 1');
  for (const room of rooms) for (const [phone, account] of await accountsOf(room.id)) if (!account.disabled) open.add(phone);
  const devices = found.filter((device) => open.has(device.phone));
  const message = { title: 'Your daily missions are ready 🎯', body: 'Open Play4Perks and earn your points for today.', url: '/customer/missions', tag: 'missions' };
  return deliver(devices.map((device) => ({ device, message })), send);
}

async function processPush({ now = new Date(), send = webPush.send } = {}) {
  let sent = 0;
  // One kind of message that fails must not hold up the others.
  for (const step of [() => ownNotices(now, send), () => chatReplies(send), () => promoNews(now, send), () => missionReminder(now, send), () => staffNews(now, send)]) {
    try { sent += await step(); } catch (error) { console.error('phone notifications failed:', error); }
  }
  return sent;
}

function startPushJobs() {
  if (!webPush.isReady()) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await processPush().catch((error) => console.error('phone notification job failed:', error));
    running = false;
  };
  setInterval(run, JOB_SECONDS * 1000).unref();
  const tidy = () => db.query('DELETE FROM push_log WHERE sent_at < NOW() - INTERVAL 7 DAY').catch((error) => console.error('phone notification tidy-up failed:', error));
  tidy();
  setInterval(tidy, 24 * 3600 * 1000).unref();
}

// ---------- The player's switch ----------

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireCustomerAuth, express.json({ limit: '4kb' }));

// The key a browser needs to switch them on; null while this server has none.
router.get('/', (req, res) => res.json({ success: true, key: webPush.isReady() ? webPush.publicKey() : null }));

// Asked when the app opens on a device that has them on in the browser: is it on for this player?
// Signing in again wakes the player's own device; another player on it starts with it off.
router.post('/check', answer(async (req, res) => {
  if (!webPush.isPushAddress(req.body?.endpoint)) return res.json({ success: true, on: false, promos: true });
  const key = [hash(req.body.endpoint), req.customerPhone];
  await db.query('UPDATE push_subscriptions SET active = 1, created_at = NOW() WHERE endpoint_hash = ? AND phone = ? AND active = 0', key);
  const [[row]] = await db.query('SELECT promos FROM push_subscriptions WHERE endpoint_hash = ? AND phone = ?', key);
  return res.json({ success: true, on: Boolean(row), promos: row ? Boolean(Number(row.promos)) : true });
}));

router.put('/', answer(async (req, res) => {
  if (!webPush.isReady()) return refuse(res, 409, 'NOT_READY', 'Notifications are not available yet.');
  const { endpoint, p256dh, auth, promos } = req.body || {};
  if (!webPush.isPushAddress(endpoint) || !webPush.areDeviceKeys(p256dh, auth) || typeof promos !== 'boolean') return refuse(res, 400, 'VALIDATION_ERROR', 'This browser can’t get our notifications.');
  const device = { endpoint, p256dh, auth };
  const [saved] = await db.query(
    `INSERT INTO push_subscriptions (phone, endpoint_hash, endpoint, p256dh, auth, promos) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE created_at = IF(phone = VALUES(phone), created_at, NOW()), phone = VALUES(phone), p256dh = VALUES(p256dh), auth = VALUES(auth), promos = VALUES(promos), active = 1`,
    [req.customerPhone, hash(endpoint), endpoint, p256dh, auth, promos ? 1 : 0],
  );
  await db.query(
    `DELETE FROM push_subscriptions WHERE phone = ? AND id NOT IN (SELECT id FROM (SELECT id FROM push_subscriptions WHERE phone = ? ORDER BY id DESC LIMIT ${MAX_DEVICES}) newest)`,
    [req.customerPhone, req.customerPhone],
  );
  // The first message says that it works.
  if (saved.affectedRows === 1) webPush.send(device, { title: 'Notifications are on 🎉', body: 'You will hear from us here.', url: '/customer', tag: 'welcome' }).catch(() => {});
  return res.json({ success: true, on: true, promos });
}));

router.post('/off', answer(async (req, res) => {
  await db.query('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND phone = ?', [hash(req.body?.endpoint), req.customerPhone]);
  return res.json({ success: true, on: false, keep: await usedElsewhere(req.body?.endpoint, 'push_subscriptions') });
}));

// Signed out: nothing arrives on this device until the same player signs in again.
router.post('/pause', answer(async (req, res) => {
  await db.query('UPDATE push_subscriptions SET active = 0 WHERE endpoint_hash = ? AND phone = ?', [hash(req.body?.endpoint), req.customerPhone]);
  return res.json({ success: true });
}));

module.exports = { router, processPush, startPushJobs, isQuiet, messageFor, promoMessage };

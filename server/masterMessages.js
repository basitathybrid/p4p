// "Send a message": the master account writes to the players of its own game room, everyone or one
// group. A message is a notice under each player's bell; pushNotifications.js brings the same notice
// to the phones of players who have notifications on (at night from 9 AM Eastern).
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requireMaster } = require('./masterOnly');
const { requestRoomId } = require('./gameRooms');
const { roomFeatures } = require('./roomFeatures');
const { shownTierSql } = require('./tierWelcome');
const { verifyAgainSql } = require('./birthdayAgain');
const { missionDayString } = require('./easternTime');
const { writeAuditLog } = require('./auditLog');
const { isQuiet } = require('./pushNotifications');

const TITLE_MAX = 60;
const MESSAGE_MAX = 300;
const AWAY_DAYS = 7;
const HISTORY = 20;

const tier = (name) => ({ label: `${name} players`, sql: () => `${shownTierSql('u')} = '${name}'` });

// Who can get it. `a` is the player's membership of the room, `u` their tier there.
const GROUPS = {
  everyone: { label: 'Everyone', sql: () => 'TRUE' },
  verify_again: { label: 'Must verify birthday again', feature: 'birthday_freeplay', sql: () => verifyAgainSql('a') },
  not_verified: {
    label: 'Birthday not verified yet', feature: 'birthday_freeplay',
    sql: () => 'NOT EXISTS (SELECT 1 FROM customer_birthdays b WHERE b.customer_phone = a.phone AND b.game_room_id = a.game_room_id)',
  },
  away: {
    label: `Not in the app for ${AWAY_DAYS} days`,
    sql: () => `NOT EXISTS (SELECT 1 FROM customer_login_days d WHERE d.phone = a.phone AND d.game_room_id = a.game_room_id AND d.activity_date > '${missionDayString(new Date(Date.now() - AWAY_DAYS * 86400000))}')`,
  },
  bronze: tier('Bronze'),
  silver: tier('Silver'),
  gold: tier('Gold'),
  diamond: tier('Diamond'),
};

// What the button of the message opens. Only our own pages, never a link that somebody typed.
const PAGES = {
  birthday: { label: 'Birthday Rewards', url: '/customer/birthday', feature: 'birthday_freeplay' },
  promos: { label: 'Promos', url: '/customer/promos', feature: 'promos' },
  missions: { label: 'Daily Missions', url: '/customer/missions', feature: 'daily_missions' },
  claim: { label: 'Claim Game Credit', url: '/customer/game-credit', feature: 'game_credit' },
  refer: { label: 'Refer a Friend', url: '/customer/refer', feature: 'referrals' },
  feed: { label: 'Community Feed', url: '/customer/feed', feature: 'community_feed' },
  chat: { label: 'Chat With Us', url: '/customer/chat', feature: 'support_chat' },
};

const has = (list, key) => typeof key === 'string' && Object.hasOwn(list, key);
const oneLine = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const isOn = ({ feature }, features) => !feature || (features[feature] && !(feature === 'support_chat' && features.live_chat));

// The message from the form, or { problem } in words for the page.
function readMessage(body, features) {
  const { group, page, requestKey } = body || {};
  const [title, message] = [oneLine(body?.title), oneLine(body?.message)];
  if (!title) return { problem: 'Write a title.' };
  if (title.length > TITLE_MAX) return { problem: `The title can have up to ${TITLE_MAX} characters.` };
  if (!message) return { problem: 'Write a message.' };
  if (message.length > MESSAGE_MAX) return { problem: `The message can have up to ${MESSAGE_MAX} characters.` };
  if (!has(GROUPS, group) || !isOn(GROUPS[group], features)) return { problem: 'Choose who gets it.' };
  if (page && (!has(PAGES, page) || !isOn(PAGES[page], features))) return { problem: 'Choose what the message opens.' };
  if (typeof requestKey !== 'string' || !/^[\w-]{16,64}$/.test(requestKey)) return { problem: 'Please open this page again.' };
  return { title, message, group, page: page || null, requestKey };
}

const FROM_SQL = `FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
  WHERE a.game_room_id = ? AND a.status = 'approved'`;

async function countGroups(gameRoomId, features) {
  const groups = Object.entries(GROUPS).filter(([, group]) => isOn(group, features));
  const [rows] = await db.query(
    `SELECT ${groups.map(([key]) => `COALESCE(SUM(who.${key}), 0) AS ${key}, COALESCE(SUM(who.${key} AND who.phoneOn), 0) AS ${key}_phones`).join(', ')}
     FROM (SELECT ${groups.map(([key, group]) => `(${group.sql()}) AS ${key}`).join(', ')},
       EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.phone = a.phone AND s.active = 1) AS phoneOn ${FROM_SQL}) who`, [gameRoomId],
  );
  return groups.map(([key, { label }]) => ({ key, label, players: Number(rows[0][key]), phones: Number(rows[0][`${key}_phones`]) }));
}

async function history(gameRoomId) {
  const [rows] = await db.query(
    `SELECT id, title, message, audience, page, players, sent_by AS sentBy, UNIX_TIMESTAMP(created_at) AS at
     FROM master_messages WHERE game_room_id = ? ORDER BY id DESC LIMIT ${HISTORY}`, [gameRoomId],
  );
  if (!rows.length) return [];
  const [opened] = await db.query(
    `SELECT event_key AS eventKey, COUNT(*) AS players FROM notifications
     WHERE recipient_role = 'customer' AND game_room_id = ? AND event_key IN (?) AND read_at IS NOT NULL GROUP BY event_key`,
    [gameRoomId, rows.map(({ id }) => `master-message:${id}`)],
  );
  return rows.map(({ audience, page, at, ...row }) => ({
    ...row, at: Number(at) * 1000, group: GROUPS[audience]?.label || 'Players', page: PAGES[page]?.label || null,
    opened: Number(opened.find(({ eventKey }) => eventKey === `master-message:${row.id}`)?.players || 0),
  }));
}

// Everything in one step: either every player of the group has it, or nobody.
async function sendMessage({ title, message, group, page, requestKey }, gameRoomId, sender) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const name = String(sender.name || sender.username || 'Master account').slice(0, 255);
    // The same press twice (a double tap, a slow connection) has the same key and is sent once.
    const [saved] = await conn.query(
      'INSERT IGNORE INTO master_messages (game_room_id, request_key, title, message, audience, page, sent_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [gameRoomId, requestKey, title, message, group, page, name],
    );
    if (!saved.affectedRows) {
      await conn.rollback();
      const [[before]] = await db.query('SELECT players FROM master_messages WHERE game_room_id = ? AND request_key = ?', [gameRoomId, requestKey]);
      return before?.players || 0;
    }
    const target = PAGES[page];
    const [told] = await conn.query(
      `INSERT IGNORE INTO notifications (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
       SELECT 'customer', a.phone, ?, ?, 'info', ?, ?, ?, a.game_room_id ${FROM_SQL} AND (${GROUPS[group].sql()})`,
      [title, message, `master-message:${saved.insertId}`, target?.url || null, JSON.stringify({ kind: 'master_message', ...(target && { actionLabel: `Open ${target.label}` }) }), gameRoomId],
    );
    if (!told.affectedRows) {
      await conn.rollback();
      return 0;
    }
    await conn.query('UPDATE master_messages SET players = ? WHERE id = ?', [told.affectedRows, saved.insertId]);
    await writeAuditLog(sender, 'message_sent_to_players', 'message', saved.insertId, { title, message, group: GROUPS[group].label, players: told.affectedRows }, conn);
    await conn.commit();
    return told.affectedRows;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

const answer = (work) => async (req, res) => {
  try {
    await work(req, res);
  } catch (error) {
    console.error('message to players failed:', error);
    res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
};

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireSupervisorAuth, requireMaster, express.json({ limit: '8kb' }));

router.get('/', answer(async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const features = await roomFeatures(gameRoomId);
  const [groups, sent] = await Promise.all([countGroups(gameRoomId, features), history(gameRoomId)]);
  const pages = Object.entries(PAGES).filter(([, page]) => isOn(page, features)).map(([key, { label }]) => ({ key, label }));
  res.json({ success: true, groups, pages, sent, night: isQuiet(new Date()), titleMax: TITLE_MAX, messageMax: MESSAGE_MAX });
}));

router.post('/', answer(async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const message = readMessage(req.body, await roomFeatures(gameRoomId));
  if (message.problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: message.problem });
  const players = await sendMessage(message, gameRoomId, req.user);
  if (!players) return res.status(409).json({ success: false, code: 'NOBODY', message: 'Nobody is in this group right now, so nothing was sent.' });
  return res.status(201).json({ success: true, players });
}));

module.exports = { router, readMessage, GROUPS, PAGES };

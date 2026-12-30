// A player changes their phone number (user, 2026-12-30: some change it on PayFe and then need it
// here too). The phone number is the player's login and the key of everything they have, so:
//   1. they are signed in, type their password, and type the code texted to the new number;
//   2. a supervisor of one of their game rooms approves it;
//   3. everything moves to the new number in one database transaction, or nothing does.
// The old number stays theirs for a while (movedPhones.js).
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const twilioService = require('./services/twilioService');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { isValidUsPhone, normalizePhone } = require('./signupService');
const { createLimiter, MAX_CODES, MAX_TRIES } = require('./passwordReset');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const { createNotification, notifySupervisors } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { KEEP_DAYS, recentlyMoved } = require('./movedPhones');

const PAYFE_LOCK = 'p4p:payfe-sync'; // the same as in payfeSync.js
const PHONE_COLUMNS = ['phone', 'customer_phone', 'inviter_phone', 'friend_phone', 'reporter_phone'];
// Not a player's own things: sign-ups never finished, and people asking to open a game room.
const NOT_PLAYERS = ['signup_sessions', 'signup_problems', 'gameroom_requests'];

class Refusal extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const TAKEN = 'This number already has its own Play4Perks account. Please write to your game room, they can help you.';

const ending = (phone) => String(phone).slice(-4);

// ---------- Moving everything ----------

// The tables with a player's number, read from the database, so one added later is not forgotten.
async function phoneTables(conn) {
  const [columns] = await conn.query(
    `SELECT c.table_name AS tableName, c.column_name AS columnName, c.extra AS extra FROM information_schema.columns c
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = DATABASE() AND (c.column_name IN (?) OR c.extra LIKE '%on update%') AND c.table_name NOT IN (?)`,
    [PHONE_COLUMNS, NOT_PLAYERS],
  );
  const stamps = new Map(columns.filter((column) => /on update/i.test(column.extra)).map((column) => [column.tableName, column.columnName]));
  return columns.filter((column) => PHONE_COLUMNS.includes(column.columnName)).map((column) => ({ ...column, stamp: stamps.get(column.tableName) }));
}

// Inside the caller's transaction, on a connection whose foreign key checks are off: parents and
// children change one after the other. Everything is counted again before it may be saved.
async function movePlayer(conn, from, to) {
  await conn.query('DELETE FROM signup_sessions WHERE phone IN (?)', [[from, to]]);
  await conn.query('DELETE FROM signup_problems WHERE phone IN (?)', [[from, to]]);
  const tables = await phoneTables(conn);
  for (const { tableName, columnName, stamp } of tables) {
    // The "last changed" time stays: nothing about the row itself is new.
    await conn.query(`UPDATE ?? SET ?? = ?${stamp ? ', ?? = ??' : ''} WHERE ?? = ?`,
      [tableName, columnName, to, ...(stamp ? [stamp, stamp] : []), columnName, from]);
  }
  // Places where the number is part of a longer text.
  const inside = [
    ['applications', 'profile_id', `profile-${from}`, `profile-${to}`],
    ['promo_awards', 'transaction_id', `login:${from}`, `login:${to}`],
    ['feed_likes', 'liker_key', `c:${from}`, `c:${to}`],
    ['feed_images', 'uploader_key', `c:${from}`, `c:${to}`],
  ];
  for (const [table, column, before, after] of inside) await conn.query('UPDATE ?? SET ?? = ? WHERE ?? = ?', [table, column, after, column, before]);
  for (const table of ['feed_posts', 'feed_comments']) await conn.query("UPDATE ?? SET author_id = ? WHERE author_role = 'customer' AND author_id = ?", [table, to, from]);
  await conn.query('UPDATE feed_seen SET viewer_key = REPLACE(viewer_key, ?, ?) WHERE viewer_key LIKE ?', [`c:${from}@`, `c:${to}@`, `c:${from}@%`]);
  // Their own notices, and the staff's alerts about them, whose buttons open the player by number.
  await conn.query(
    `UPDATE notifications SET recipient_id = IF(recipient_role = 'customer' AND recipient_id = ?, ?, recipient_id),
       event_key = REPLACE(event_key, ?, ?), action_url = REPLACE(action_url, ?, ?),
       metadata = CAST(REPLACE(CAST(metadata AS CHAR), ?, ?) AS JSON)
     WHERE (recipient_role = 'customer' AND recipient_id = ?)
        OR (game_room_id IN (SELECT game_room_id FROM applications WHERE phone = ?)
            AND (event_key LIKE ? OR action_url LIKE ? OR JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?))`,
    [from, to, from, to, from, to, from, to, from, to, `%:${from}%`, `%${from}%`, from],
  );
  for (const { tableName, columnName } of tables) {
    const [[row]] = await conn.query('SELECT COUNT(*) AS still FROM ?? WHERE ?? = ?', [tableName, columnName, from]);
    if (Number(row.still)) throw new Error(`phone change left rows in ${tableName}.${columnName}`);
  }
}

// ---------- Rules ----------

async function hasOwnAccount(conn, phone) {
  const [rows] = await conn.query('SELECT 1 FROM customers WHERE phone = ? UNION SELECT 1 FROM applications WHERE phone = ? LIMIT 1', [phone, phone]);
  return rows.length > 0;
}

// What the player sees: a waiting request, else how the last one ended.
async function myRequest(phone) {
  const [[row]] = await db.query(
    `SELECT id, new_phone AS newPhone, status, DATE_FORMAT(COALESCE(decided_at_utc, created_at_utc), '%Y-%m-%dT%H:%i:%sZ') AS at,
            decided_at_utc > UTC_TIMESTAMP() - INTERVAL 7 DAY AS isRecent
     FROM player_phone_changes WHERE (old_phone = ? AND status IN ('pending', 'rejected')) OR (new_phone = ? AND status = 'approved')
     ORDER BY id DESC LIMIT 1`,
    [phone, phone],
  );
  if (!row || (row.status !== 'pending' && !Number(row.isRecent))) return null;
  return { id: Number(row.id), newPhone: row.newPhone, status: row.status, at: row.at };
}

async function checkMayAsk(phone, newPhone) {
  if (newPhone === phone) throw new Refusal(400, 'SAME_PHONE', 'This is already your phone number.');
  const [[waiting]] = await db.query("SELECT 1 AS found FROM player_phone_changes WHERE old_phone = ? AND status = 'pending'", [phone]);
  if (waiting) throw new Refusal(409, 'ALREADY_WAITING', 'You already asked to change your number. Your game room will answer soon.');
  const [[last]] = await db.query(
    `SELECT DATE_FORMAT(decided_at_utc + INTERVAL ? DAY, '%M %e') AS again FROM player_phone_changes
     WHERE new_phone = ? AND status = 'approved' AND decided_at_utc > UTC_TIMESTAMP() - INTERVAL ? DAY ORDER BY id DESC LIMIT 1`,
    [KEEP_DAYS, phone, KEEP_DAYS],
  );
  if (last) throw new Refusal(409, 'TOO_SOON', `You can change your number once in ${KEEP_DAYS} days. You can do it again after ${last.again}.`);
}

const codeLimit = createLimiter(MAX_CODES);
const tryLimit = createLimiter(MAX_TRIES);
const passwordLimit = createLimiter(MAX_TRIES);

function count(limit, ...keys) {
  for (const key of keys) {
    const allowed = limit.take(key);
    if (!allowed.ok) throw new Refusal(429, 'TOO_MANY_TRIES', `Too many tries. Please try again in ${Math.ceil(allowed.retryAfterSeconds / 60)} minutes.`);
  }
}

async function checkPassword(phone, password) {
  count(passwordLimit, phone);
  const [[player]] = await db.query('SELECT password_hash FROM customers WHERE phone = ?', [phone]);
  if (!player || !password || !(await bcrypt.compare(String(password), player.password_hash))) {
    throw new Refusal(400, 'WRONG_PASSWORD', 'This password is not right.');
  }
  passwordLimit.clear(phone);
}

function readNewPhone(value) {
  const typed = String(value ?? '').replace(/[\s().-]/g, '');
  if (!isValidUsPhone(typed)) throw new Refusal(400, 'INVALID_PHONE', 'Enter a valid 10-digit US phone number.');
  return normalizePhone(typed);
}

const answer = (what, work) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, ...(await work(req)) });
  } catch (error) {
    if (error instanceof Refusal) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
    // Never the whole database error: it carries phone numbers.
    console.error(`${what} failed:`, error.code || '', String(error.message).replace(/\d{7,}/g, '…'));
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Nothing was changed. Please try again.' });
  }
};

// ---------- The player ----------

const playerRouter = express.Router();
playerRouter.use(requireCustomerAuth, express.json({ limit: '2kb' }));

playerRouter.get('/', answer('load phone change', async (req) => ({ request: await myRequest(req.customerPhone) })));

playerRouter.post('/code', answer('phone change code', async (req) => {
  const phone = req.customerPhone;
  const newPhone = readNewPhone(req.body?.newPhone);
  await checkMayAsk(phone, newPhone);
  await checkPassword(phone, req.body?.password);
  count(codeLimit, `from:${phone}`, `to:${newPhone}`);
  try {
    await twilioService.startOtpVerification(newPhone);
  } catch (error) {
    if (error.code === 'INVALID_PHONE') throw new Refusal(400, 'INVALID_PHONE', 'This number cannot get text messages. Check it, or use another one.');
    console.error('phone change text failed:', error.code || '');
    throw new Refusal(502, 'TEXT_FAILED', 'We could not send a text to this number right now. Please try again later.');
  }
  return {};
}));

playerRouter.post('/confirm', answer('ask phone change', async (req) => {
  const phone = req.customerPhone;
  const newPhone = readNewPhone(req.body?.newPhone);
  const code = String(req.body?.code ?? '').trim();
  if (!/^\d{4,10}$/.test(code)) throw new Refusal(400, 'CODE_INVALID', 'Enter the code from the text message.');
  await checkMayAsk(phone, newPhone);
  await checkPassword(phone, req.body?.password);
  count(tryLimit, `from:${phone}`, `to:${newPhone}`);
  const check = await twilioService.checkOtpVerification(newPhone, code).catch((error) => {
    if (Number(error.status) === 404) return { ok: false };
    throw error;
  });
  if (!check.ok) throw new Refusal(400, 'CODE_INVALID', 'This code is wrong or has expired. Check it, or ask for a new one.');
  // Only said to someone who has the phone in hand.
  if (await hasOwnAccount(db, newPhone)) throw new Refusal(409, 'PHONE_TAKEN', TAKEN);
  if (await recentlyMoved(newPhone)) throw new Refusal(409, 'PHONE_TAKEN', 'This number was used by another player a short time ago. Please write to your game room.');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [saved] = await conn.query(
      "INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc) VALUES (?, ?, ?, 'pending', UTC_TIMESTAMP())",
      [phone, newPhone, requestRoomId(req)],
    );
    const [rooms] = await conn.query("SELECT game_room_id AS id, name FROM applications WHERE phone = ? AND status = 'approved'", [phone]);
    for (const room of rooms) {
      await notifySupervisors({
        connection: conn, gameRoomId: room.id, title: 'New phone number to approve',
        message: `${room.name} asked to change their phone number.`, eventKey: `phone-change:new:${saved.insertId}`,
        actionUrl: '/supervisor/approvals#phone-changes', metadata: { kind: 'phone_change', requestId: saved.insertId, actionLabel: 'Open the request' },
      });
    }
    await createNotification({
      connection: conn, gameRoomId: requestRoomId(req), recipientRole: 'customer', recipientId: phone, type: 'info',
      title: 'You asked to change your number',
      message: `Your game room checks it first. The new number ends in ${ending(newPhone)}. Was this not you? Cancel it in your profile and change your password.`,
      eventKey: `phone-change:asked:${saved.insertId}`, actionUrl: '/customer/profile', metadata: { kind: 'phone_change_asked', actionLabel: 'View my profile' },
    });
    await writeAuditLog({ role: 'customer', name: 'Player (from the app)', gameRoomId: requestRoomId(req) }, 'phone_change_asked', 'customer', phone, { newPhone }, conn);
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    if (error.code === 'ER_DUP_ENTRY') throw new Refusal(409, 'ALREADY_WAITING', 'A change for this number is already waiting. Your game room will answer soon.');
    throw error;
  } finally {
    conn.release();
  }
  tryLimit.clear(`from:${phone}`);
  tryLimit.clear(`to:${newPhone}`);
  return { request: await myRequest(phone) };
}));

playerRouter.delete('/', answer('cancel phone change', async (req) => {
  const [result] = await db.query("UPDATE player_phone_changes SET status = 'cancelled', decided_at_utc = UTC_TIMESTAMP() WHERE old_phone = ? AND status = 'pending'", [req.customerPhone]);
  if (result.affectedRows) await writeAuditLog({ role: 'customer', name: 'Player (from the app)', gameRoomId: requestRoomId(req) }, 'phone_change_cancelled', 'customer', req.customerPhone, {});
  return { request: await myRequest(req.customerPhone) };
}));

// ---------- The staff ----------

// Requests of players approved in this game room, with what helps to decide: deposits under both numbers.
const SENT = "payment.game_room_id = member.game_room_id AND payment.kind = 'payment' AND LOWER(payment.transaction_type) = 'send' AND LOWER(payment.transaction_status) = 'completed'";
const WAITING_SQL = `SELECT c.id, c.old_phone AS oldPhone, c.new_phone AS newPhone, member.name, member.player_mobile_id AS mobileId,
    DATE_FORMAT(c.created_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS at,
    (SELECT COUNT(*) FROM payfe_transactions payment WHERE payment.phone = c.old_phone AND ${SENT}) AS oldDeposits,
    (SELECT COUNT(*) FROM payfe_transactions payment WHERE payment.phone = c.new_phone AND ${SENT}) AS newDeposits,
    (SELECT COUNT(*) FROM applications other WHERE other.phone = c.old_phone AND other.status = 'approved' AND other.game_room_id <> member.game_room_id) AS otherRooms
  FROM player_phone_changes c JOIN applications member ON member.phone = c.old_phone AND member.game_room_id = ? AND member.status = 'approved'
  WHERE c.status = 'pending'`;

async function approve(req, id) {
  const conn = await db.getConnection();
  let locked = false;
  try {
    // A PayFe check must not write deposits while the number changes.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 20) AS acquired', [PAYFE_LOCK]);
    if (!Number(lock?.acquired)) throw new Refusal(503, 'BUSY', 'Deposits are being checked right now. Please try again in a minute.');
    locked = true;
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    await conn.beginTransaction();
    const [[change]] = await conn.query('SELECT id, old_phone AS oldPhone, new_phone AS newPhone, status FROM player_phone_changes WHERE id = ? FOR UPDATE', [id]);
    if (change?.status !== 'pending') throw new Refusal(409, 'ALREADY_ANSWERED', 'This request was already answered or cancelled.');
    const { oldPhone, newPhone } = change;
    await conn.query('SELECT phone FROM customers WHERE phone = ? FOR UPDATE', [oldPhone]);
    const [members] = await conn.query('SELECT game_room_id AS roomId, status, name FROM applications WHERE phone = ? FOR UPDATE', [oldPhone]);
    const here = members.find((member) => Number(member.roomId) === requestRoomId(req) && member.status === 'approved');
    if (!here) throw new Refusal(404, 'NOT_FOUND', 'This player is not in your game room any more.');
    if (await hasOwnAccount(conn, newPhone)) {
      throw new Refusal(409, 'PHONE_TAKEN', 'Someone signed up with the new number in the meantime. Reject this request, and sort out the second account with the player first.');
    }
    await movePlayer(conn, oldPhone, newPhone);
    await conn.query("UPDATE player_phone_changes SET status = 'approved', decided_at_utc = UTC_TIMESTAMP(), decided_by = ? WHERE id = ?", [String(req.user.name || req.user.username || '').slice(0, 255), id]);
    for (const member of members) {
      // Deposits they already made with the new number count now, by the usual rules.
      if (member.status === 'approved') await flagPlayerForPayfeRewards(conn, newPhone, member.roomId);
      await writeAuditLog({ ...req.user, gameRoomId: member.roomId }, 'phone_changed', 'customer', newPhone, { from: oldPhone, to: newPhone }, conn);
    }
    await createNotification({
      connection: conn, gameRoomId: here.roomId, recipientRole: 'customer', recipientId: newPhone, type: 'success', title: 'Your phone number is changed ✅',
      message: 'Log in with your new number and the same password. Everything you had is still here.',
      eventKey: `phone-change:done:${id}`, actionUrl: '/customer/profile', metadata: { kind: 'phone_change_done', actionLabel: 'View my profile' },
    });
    await conn.commit();
    return { name: here.name, newPhone };
  } catch (error) {
    await conn.rollback().catch(() => {});
    if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw new Refusal(503, 'BUSY', 'The player is using the app right now. Please try again in a moment.');
    throw error;
  } finally {
    // The connection goes back to the others only with its checks on; else it is thrown away.
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [PAYFE_LOCK]);
      conn.release();
    } catch { conn.destroy(); }
  }
}

async function reject(req, id) {
  const [[change]] = await db.query(`${WAITING_SQL} AND c.id = ?`, [requestRoomId(req), id]);
  const [result] = change ? await db.query(
    "UPDATE player_phone_changes SET status = 'rejected', decided_at_utc = UTC_TIMESTAMP(), decided_by = ? WHERE id = ? AND status = 'pending'",
    [String(req.user.name || req.user.username || '').slice(0, 255), id],
  ) : [{}];
  if (!result.affectedRows) throw new Refusal(409, 'ALREADY_ANSWERED', 'This request was already answered or cancelled.');
  await writeAuditLog(req.user, 'phone_change_rejected', 'customer', change.oldPhone, { newPhone: change.newPhone });
  await createNotification({
    gameRoomId: requestRoomId(req), recipientRole: 'customer', recipientId: change.oldPhone, type: 'info', title: 'Your number was not changed',
    message: 'Your game room did not approve the new phone number. Keep using your old one, and write to them if you have a question.',
    eventKey: `phone-change:rejected:${id}`, actionUrl: '/customer/chat', metadata: { kind: 'phone_change_rejected', actionLabel: 'Write to my game room' },
  });
  return { name: change.name };
}

const staffRouter = express.Router();
staffRouter.use(requireSupervisorAuth, express.json({ limit: '1kb' }));

staffRouter.get('/', answer('list phone changes', async (req) => {
  const [rows] = await db.query(`${WAITING_SQL} ORDER BY c.id`, [requestRoomId(req)]);
  return { waiting: rows.map((row) => ({ ...row, id: Number(row.id), oldDeposits: Number(row.oldDeposits), newDeposits: Number(row.newDeposits), otherRooms: Number(row.otherRooms) })) };
}));

for (const [name, decide] of Object.entries({ approve, reject })) {
  staffRouter.post(`/:id/${name}`, answer(`${name} phone change`, async (req) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Refusal(404, 'NOT_FOUND', 'This request does not exist.');
    return decide(req, id);
  }));
}

module.exports = { playerRouter, staffRouter, phoneTables, NOT_PLAYERS, PHONE_COLUMNS };

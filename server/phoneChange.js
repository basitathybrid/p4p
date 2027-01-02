// A player changes their phone number (user, 2026-12-30: some change it on PayFe and then need it
// here too). The phone number is the player's login and the key of everything they have, so:
//   1. they are signed in, type their password, and type the code texted to the new number;
//   2. every game room they play in gets a request of its own, and its supervisors decide;
//   3. what they have in that room moves to the new number in one database transaction, or nothing does.
// Until every room said yes the player has two logins: the new number for the rooms that approved,
// the old one for the rest. The last approval brings the two together.
// The old number stays theirs for a while (movedPhones.js).
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const twilioService = require('./services/twilioService');
const internetNumbers = require('./internetNumbers');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { isValidUsPhone, normalizePhone } = require('./signupService');
const { createLimiter, MAX_CODES, MAX_TRIES } = require('./passwordReset');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const { createNotification, notifySupervisors } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { KEEP_DAYS, recentlyMoved } = require('./movedPhones');
const { BANNED_SIGNUP, BANNED_STAFF, isBanned } = require('./bans');

const PAYFE_LOCK = 'p4p:payfe-sync'; // the same as in payfeSync.js
const PHONE_COLUMNS = ['phone', 'customer_phone', 'inviter_phone', 'friend_phone', 'reporter_phone'];
// Not a player's own things: sign-ups never finished, and people asking to open a game room.
// A ban stays on the number it was given to.
const NOT_PLAYERS = ['signup_sessions', 'signup_problems', 'gameroom_requests', 'banned_phones'];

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
     WHERE c.table_schema = DATABASE() AND (c.column_name IN (?) OR c.column_name = 'game_room_id' OR c.extra LIKE '%on update%') AND c.table_name NOT IN (?)`,
    [PHONE_COLUMNS, NOT_PLAYERS],
  );
  const stamps = new Map(columns.filter((column) => /on update/i.test(column.extra)).map((column) => [column.tableName, column.columnName]));
  const perRoom = new Set(columns.filter((column) => column.columnName === 'game_room_id').map((column) => column.tableName));
  return columns.filter((column) => PHONE_COLUMNS.includes(column.columnName))
    .map((column) => ({ ...column, stamp: stamps.get(column.tableName), perRoom: perRoom.has(column.tableName) }));
}

// The login itself: password, picture, and on which devices the app is installed.
async function moveLogin(conn, from, to, roomId, isLast) {
  const [[there]] = await conn.query('SELECT phone FROM customers WHERE phone = ? FOR UPDATE', [to]);
  if (!there && isLast) return; // moves with the other tables
  if (!there) {
    await conn.query(
      `INSERT INTO customers (phone, password_hash, profile_image_key, created_at, last_game_room_id, choose_room_on_login)
       SELECT ?, password_hash, profile_image_key, created_at, ?, 0 FROM customers WHERE phone = ?`,
      [to, roomId, from],
    );
  }
  await conn.query('INSERT IGNORE INTO customer_home_screen (phone, device, added_at) SELECT ?, device, added_at FROM customer_home_screen WHERE phone = ?', [to, from]);
  if (!isLast) return;
  const [[old]] = await conn.query('SELECT profile_image_key AS picture FROM customers WHERE phone = ?', [from]);
  await conn.query('UPDATE customers SET profile_image_key = COALESCE(profile_image_key, ?) WHERE phone = ?', [old?.picture || null, to]);
  await conn.query('DELETE FROM customers WHERE phone = ?', [from]);
  await conn.query('DELETE FROM customer_home_screen WHERE phone = ?', [from]);
}

// Inside the caller's transaction, on a connection whose foreign key checks are off: parents and
// children change one after the other. Moves what the player has in one game room; `isLast` also
// moves the login and whatever is left. Everything is counted again before it may be saved.
async function movePlayer(conn, from, to, roomId, isLast) {
  await conn.query('DELETE FROM signup_sessions WHERE phone IN (?)', [[from, to]]);
  await conn.query('DELETE FROM signup_problems WHERE phone IN (?)', [[from, to]]);
  await moveLogin(conn, from, to, roomId, isLast);
  const tables = (await phoneTables(conn)).filter((table) => isLast || table.perRoom);
  const here = isLast ? '' : ' AND game_room_id = ?';
  const room = isLast ? [] : [roomId];
  for (const { tableName, columnName, stamp } of tables) {
    // The "last changed" time stays: nothing about the row itself is new.
    await conn.query(`UPDATE ?? SET ?? = ?${stamp ? ', ?? = ??' : ''} WHERE ?? = ?${here}`,
      [tableName, columnName, to, ...(stamp ? [stamp, stamp] : []), columnName, from, ...room]);
  }
  // Places where the number is part of a longer text.
  const inside = [
    ['applications', 'profile_id', `profile-${from}`, `profile-${to}`],
    ['promo_awards', 'transaction_id', `login:${from}`, `login:${to}`],
  ];
  for (const [table, column, before, after] of inside) await conn.query(`UPDATE ?? SET ?? = ? WHERE ?? = ?${here}`, [table, column, after, column, before, ...room]);
  const ofPosts = isLast ? '' : ' AND post_id IN (SELECT id FROM feed_posts WHERE game_room_id = ?)';
  for (const [table, column] of [['feed_likes', 'liker_key'], ['feed_fires', 'liker_key'], ['feed_images', 'uploader_key']]) {
    await conn.query(`UPDATE ?? SET ?? = ? WHERE ?? = ?${ofPosts}`, [table, column, `c:${to}`, column, `c:${from}`, ...room]);
  }
  for (const table of ['feed_posts', 'feed_comments']) await conn.query(`UPDATE ?? SET author_id = ? WHERE author_role = 'customer' AND author_id = ?${here}`, [table, to, from, ...room]);
  await conn.query('UPDATE feed_seen SET viewer_key = REPLACE(viewer_key, ?, ?) WHERE viewer_key LIKE ?', [`c:${from}@`, `c:${to}@`, `c:${from}@${isLast ? '%' : roomId}`]);
  // Their own notices, and the staff's alerts about them, whose buttons open the player by number.
  await conn.query(
    `UPDATE notifications SET recipient_id = IF(recipient_role = 'customer' AND recipient_id = ?, ?, recipient_id),
       event_key = REPLACE(event_key, ?, ?), action_url = REPLACE(action_url, ?, ?),
       metadata = CAST(REPLACE(CAST(metadata AS CHAR), ?, ?) AS JSON)
     WHERE ((recipient_role = 'customer' AND recipient_id = ?)
        OR (game_room_id IN (SELECT game_room_id FROM applications WHERE phone = ?)
            AND (event_key LIKE ? OR action_url LIKE ? OR JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?)))${here}`,
    [from, to, from, to, from, to, from, to, from, to, `%:${from}%`, `%${from}%`, from, ...room],
  );
  for (const { tableName, columnName } of tables) {
    const [[row]] = await conn.query(`SELECT COUNT(*) AS still FROM ?? WHERE ?? = ?${here}`, [tableName, columnName, from, ...room]);
    if (Number(row.still)) throw new Error(`phone change left rows in ${tableName}.${columnName}`);
  }
}

// ---------- Rules ----------

async function hasOwnAccount(conn, phone) {
  const [rows] = await conn.query('SELECT 1 FROM customers WHERE phone = ? UNION SELECT 1 FROM applications WHERE phone = ? LIMIT 1', [phone, phone]);
  return rows.length > 0;
}

// Two numbers of one player: a room has approved the change from one to the other.
async function areLinked(conn, one, other) {
  const [[row]] = await conn.query(
    "SELECT 1 AS found FROM player_phone_changes WHERE status = 'approved' AND ((old_phone = ? AND new_phone = ?) OR (old_phone = ? AND new_phone = ?)) LIMIT 1",
    [one, other, other, one],
  );
  return Boolean(row);
}

const roomsOf = async (conn, phone) => (await conn.query(
  `SELECT a.game_room_id AS id, r.name, a.name AS player FROM applications a JOIN game_rooms r ON r.id = a.game_room_id
   WHERE a.phone = ? AND a.status = 'approved' AND a.left_at IS NULL ORDER BY a.game_room_id`,
  [phone],
))[0];

// What the player sees, with either number: the answer of every game room to their last change.
async function myRequest(phone) {
  // A room they left, or were removed from, has nothing to answer any more.
  await db.query(
    `UPDATE player_phone_changes c LEFT JOIN applications a ON a.phone = c.old_phone AND a.game_room_id = c.asked_room_id AND a.status = 'approved' AND a.left_at IS NULL
     SET c.status = 'cancelled', c.decided_at_utc = UTC_TIMESTAMP() WHERE c.old_phone = ? AND c.status = 'pending' AND a.phone IS NULL`,
    [phone],
  );
  const [[last]] = await db.query(
    `SELECT old_phone AS oldPhone, new_phone AS newPhone FROM player_phone_changes
     WHERE (old_phone = ? AND status <> 'cancelled') OR (new_phone = ? AND status = 'approved') ORDER BY id DESC LIMIT 1`,
    [phone, phone],
  );
  if (!last) return null;
  // Approved with nobody's name: a room that had nothing to decide yet (approve, below).
  const [rows] = await db.query(
    `SELECT c.asked_room_id AS roomId, r.name, c.status, c.status = 'pending' OR c.decided_at_utc > UTC_TIMESTAMP() - INTERVAL 7 DAY AS isRecent
     FROM player_phone_changes c JOIN game_rooms r ON r.id = c.asked_room_id
     WHERE c.old_phone = ? AND c.new_phone = ? AND c.status <> 'cancelled' AND (c.status <> 'approved' OR c.decided_by IS NOT NULL) ORDER BY c.id`,
    [last.oldPhone, last.newPhone],
  );
  if (!rows.some((row) => Number(row.isRecent))) return null;
  const rooms = [...new Map(rows.map((row) => [Number(row.roomId), { name: row.name, status: row.status }])).values()];
  const status = ['pending', 'rejected'].find((one) => rooms.some((room) => room.status === one)) || 'approved';
  return { newPhone: last.newPhone, isOld: last.oldPhone === phone, status, rooms };
}

const view = async (phone) => ({ request: await myRequest(phone), rooms: (await roomsOf(db, phone)).map((room) => room.name), keepDays: KEEP_DAYS });

async function checkMayAsk(phone, newPhone) {
  if (newPhone === phone) throw new Refusal(400, 'SAME_PHONE', 'This is already your phone number.');
  if (await isBanned(newPhone)) throw new Refusal(403, 'PHONE_BANNED', BANNED_SIGNUP);
  const [[waiting]] = await db.query("SELECT 1 AS found FROM player_phone_changes WHERE old_phone = ? AND status = 'pending'", [phone]);
  if (waiting) throw new Refusal(409, 'ALREADY_WAITING', 'You already asked to change your number. Your game room will answer soon.');
  // Once in KEEP_DAYS. Asking the rooms that did not say yes again, for the same number, is no new change.
  const [[last]] = await db.query(
    `SELECT DATE_FORMAT(decided_at_utc + INTERVAL ? DAY, '%M %e') AS again FROM player_phone_changes
     WHERE status = 'approved' AND decided_at_utc > UTC_TIMESTAMP() - INTERVAL ? DAY AND (new_phone = ? OR (old_phone = ? AND new_phone <> ?))
     ORDER BY id DESC LIMIT 1`,
    [KEEP_DAYS, KEEP_DAYS, phone, phone, newPhone],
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

playerRouter.get('/', answer('load phone change', async (req) => view(req.customerPhone)));

playerRouter.post('/code', answer('phone change code', async (req) => {
  const phone = req.customerPhone;
  const newPhone = readNewPhone(req.body?.newPhone);
  await checkMayAsk(phone, newPhone);
  await checkPassword(phone, req.body?.password);
  count(codeLimit, `from:${phone}`, `to:${newPhone}`);
  if (await internetNumbers.isInternetNumber(newPhone)) throw new Refusal(400, 'INTERNET_NUMBER', internetNumbers.REFUSED_TEXT);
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
  if (!await areLinked(db, phone, newPhone)) {
    if (await hasOwnAccount(db, newPhone)) throw new Refusal(409, 'PHONE_TAKEN', TAKEN);
    if (await recentlyMoved(newPhone)) throw new Refusal(409, 'PHONE_TAKEN', 'This number was used by another player a short time ago. Please write to your game room.');
  }
  const [[other]] = await db.query("SELECT 1 AS found FROM player_phone_changes WHERE new_phone = ? AND old_phone <> ? AND status = 'pending' LIMIT 1", [newPhone, phone]);
  if (other) throw new Refusal(409, 'ALREADY_WAITING', 'A change to this number is already waiting. Your game room will answer soon.');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Every game room gets its own request: its own supervisors decide.
    const rooms = await roomsOf(conn, phone);
    let first = 0;
    for (const room of rooms) {
      const [saved] = await conn.query(
        "INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc) VALUES (?, ?, ?, 'pending', UTC_TIMESTAMP())",
        [phone, newPhone, room.id],
      );
      first ||= saved.insertId;
      await notifySupervisors({
        connection: conn, gameRoomId: room.id, title: 'New phone number to approve',
        message: `${room.player} asked to change their phone number.`, eventKey: `phone-change:new:${saved.insertId}`,
        actionUrl: '/supervisor/approvals#phone-changes', metadata: { kind: 'phone_change', requestId: saved.insertId, actionLabel: 'Open the request' },
      });
    }
    await createNotification({
      connection: conn, gameRoomId: requestRoomId(req), recipientRole: 'customer', recipientId: phone, type: 'info',
      title: 'You asked to change your number',
      message: `${rooms.length > 1 ? 'Each of your game rooms checks it' : 'Your game room checks it'} first. The new number ends in ${ending(newPhone)}. Was this not you? Cancel it in your profile and change your password.`,
      eventKey: `phone-change:asked:${first}`, actionUrl: '/customer/profile', metadata: { kind: 'phone_change_asked', actionLabel: 'View my profile' },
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
  return view(phone);
}));

playerRouter.delete('/', answer('cancel phone change', async (req) => {
  const [result] = await db.query("UPDATE player_phone_changes SET status = 'cancelled', decided_at_utc = UTC_TIMESTAMP() WHERE old_phone = ? AND status = 'pending'", [req.customerPhone]);
  if (result.affectedRows) await writeAuditLog({ role: 'customer', name: 'Player (from the app)', gameRoomId: requestRoomId(req) }, 'phone_change_cancelled', 'customer', req.customerPhone, {});
  return view(req.customerPhone);
}));

// ---------- The staff ----------

// This game room's own requests, with what helps to decide: deposits under both numbers.
const SENT = "payment.game_room_id = member.game_room_id AND payment.kind = 'payment' AND LOWER(payment.transaction_type) = 'send' AND LOWER(payment.transaction_status) = 'completed'";
const WAITING_SQL = `SELECT c.id, c.old_phone AS oldPhone, c.new_phone AS newPhone, member.name, member.player_mobile_id AS mobileId,
    DATE_FORMAT(c.created_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS at,
    (SELECT COUNT(*) FROM payfe_transactions payment WHERE payment.phone = c.old_phone AND ${SENT}) AS oldDeposits,
    (SELECT COUNT(*) FROM payfe_transactions payment WHERE payment.phone = c.new_phone AND ${SENT}) AS newDeposits,
    (SELECT COUNT(*) FROM applications other WHERE other.phone = c.old_phone AND other.status = 'approved' AND other.left_at IS NULL AND other.game_room_id <> member.game_room_id) AS otherRooms
  FROM player_phone_changes c JOIN applications member ON member.phone = c.old_phone AND member.game_room_id = c.asked_room_id AND c.asked_room_id = ? AND member.status = 'approved'
  WHERE c.status = 'pending'`;

// `start` makes the request itself first, in the same transaction, and returns its id (changeByStaff).
async function approve(req, id, start = null) {
  const conn = await db.getConnection();
  let locked = false;
  try {
    // A PayFe check must not write deposits while the number changes.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 20) AS acquired', [PAYFE_LOCK]);
    if (!Number(lock?.acquired)) throw new Refusal(503, 'BUSY', 'Deposits are being checked right now. Please try again in a minute.');
    locked = true;
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    await conn.beginTransaction();
    const roomId = requestRoomId(req);
    if (start) id = await start(conn, roomId);
    const [[change]] = await conn.query('SELECT old_phone AS oldPhone, new_phone AS newPhone, status FROM player_phone_changes WHERE id = ? AND asked_room_id = ? FOR UPDATE', [id, roomId]);
    if (!change) throw new Refusal(404, 'NOT_FOUND', 'This request does not exist.');
    if (change.status !== 'pending') throw new Refusal(409, 'ALREADY_ANSWERED', 'This request was already answered or cancelled.');
    const { oldPhone, newPhone } = change;
    if (await isBanned(newPhone, conn)) throw new Refusal(409, 'PHONE_BANNED', BANNED_STAFF);
    await conn.query('SELECT phone FROM customers WHERE phone = ? FOR UPDATE', [oldPhone]);
    const [members] = await conn.query('SELECT game_room_id AS roomId, status, left_at AS leftAt, name FROM applications WHERE phone = ? FOR UPDATE', [oldPhone]);
    const here = members.find((member) => Number(member.roomId) === roomId && member.status === 'approved');
    if (!here) throw new Refusal(404, 'NOT_FOUND', 'This player is not in your game room any more.');
    const [taken] = await conn.query('SELECT game_room_id AS roomId FROM applications WHERE phone = ?', [newPhone]);
    const isTaken = (member) => taken.some((row) => Number(row.roomId) === Number(member.roomId));
    if (isTaken(here) || (await hasOwnAccount(conn, newPhone) && !await areLinked(conn, oldPhone, newPhone))) {
      throw new Refusal(409, 'PHONE_TAKEN', 'Someone signed up with the new number in the meantime. Reject this request, and sort out the second account with the player first.');
    }
    // The last game room they play in: the login and whatever is left (rooms that never approved
    // them, or that they left) goes along.
    const others = members.filter((member) => member !== here);
    const isLast = !others.some((member) => (member.status === 'approved' && !member.leftAt) || isTaken(member));
    await movePlayer(conn, oldPhone, newPhone, roomId, isLast);
    await conn.query("UPDATE player_phone_changes SET status = 'approved', decided_at_utc = UTC_TIMESTAMP(), decided_by = ? WHERE id = ?", [String(req.user.name || req.user.username || 'Supervisor').slice(0, 255), id]);
    // Deposits they already made with the new number count now, by the usual rules.
    await flagPlayerForPayfeRewards(conn, newPhone, roomId);
    if (isLast) await conn.query("UPDATE player_phone_changes SET status = 'cancelled', decided_at_utc = UTC_TIMESTAMP() WHERE old_phone = ? AND status = 'pending'", [oldPhone]);
    for (const member of isLast ? others : []) {
      await conn.query("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc, decided_at_utc) VALUES (?, ?, ?, 'approved', UTC_TIMESTAMP(), UTC_TIMESTAMP())", [oldPhone, newPhone, member.roomId]);
    }
    await writeAuditLog({ ...req.user, gameRoomId: roomId }, 'phone_changed', 'customer', newPhone, { from: oldPhone, to: newPhone, ...(start ? { by: 'staff' } : {}) }, conn);
    const [[room]] = await conn.query('SELECT name FROM game_rooms WHERE id = ?', [roomId]);
    await createNotification({
      connection: conn, gameRoomId: roomId, recipientRole: 'customer', recipientId: newPhone, type: 'success', title: 'Your phone number is changed ✅',
      message: start ? `${room.name} changed it to the number ending in ${ending(newPhone)}. Log in ${isLast ? '' : 'there '}with it and the same password. Everything you had is still here. Is this wrong? Write to them.`
        : isLast ? 'Log in with your new number and the same password. Everything you had is still here.'
        : `${room.name} uses your new number now. Everything you had here is still here. Your other game rooms decide for themselves: use your old number there until they approve.`,
      eventKey: `phone-change:done:${id}`, actionUrl: '/customer/profile', metadata: { kind: 'phone_change_done', actionLabel: 'View my profile' },
    });
    // The old number still opens the other rooms: say it there too, where they are likely to look.
    if (!isLast) {
      const stays = others.find((member) => member.status === 'approved' && !member.leftAt);
      if (stays) await createNotification({
        connection: conn, gameRoomId: stays.roomId, recipientRole: 'customer', recipientId: oldPhone, type: 'success', title: `${room.name} ${start ? 'changed your number' : 'approved your new number'} ✅`.slice(0, 150),
        message: `Log in with your new number to play in ${room.name}. This number still opens your other game rooms.`,
        eventKey: `phone-change:partly:${id}`, actionUrl: '/customer/profile', metadata: { kind: 'phone_change_partly', actionLabel: 'View my profile' },
      });
    }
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

// The staff type a player's new number themselves, in the player's record (the owner, 2026-12-31: "No edit
// phone number option"). Every supervisor can, not only the master. For their own game room only, like an approval, and without the
// 30 days' wait, so a typing mistake can be put right. The player is told, and the audit log keeps who did it.
async function changeByStaff(req, oldPhone, newPhone) {
  if (newPhone === oldPhone) throw new Refusal(400, 'SAME_PHONE', 'This is already their phone number.');
  const refuse = (message) => { throw new Refusal(409, 'PHONE_TAKEN', message); };
  if (await internetNumbers.isInternetNumber(newPhone)) throw new Refusal(400, 'INTERNET_NUMBER', 'This is an internet phone number, such as Google Voice or TextNow. Ask the player for the number of their mobile phone.');
  return approve(req, null, async (conn, roomId) => {
    const [[here]] = await conn.query("SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved' AND left_at IS NULL FOR UPDATE", [oldPhone, roomId]);
    if (!here) throw new Refusal(404, 'NOT_FOUND', 'Only the number of an approved player in your game room can be changed.');
    const [open] = await conn.query("SELECT old_phone AS oldPhone FROM player_phone_changes WHERE status = 'pending' AND (old_phone = ? OR new_phone = ?) FOR UPDATE", [oldPhone, newPhone]);
    if (open.some((row) => row.oldPhone === oldPhone)) throw new Refusal(409, 'ALREADY_WAITING', 'This player asked for a new number themselves. Answer that on Members Approval first.');
    if (open.length) refuse('Another player is waiting to change to this number.');
    // Changed in another game room already: with a third number they would have two accounts for good.
    const [[there]] = await conn.query("SELECT new_phone AS phone FROM player_phone_changes WHERE old_phone = ? AND status = 'approved' AND decided_at_utc > UTC_TIMESTAMP() - INTERVAL ? DAY ORDER BY id DESC LIMIT 1", [oldPhone, KEEP_DAYS]);
    if (there && there.phone !== newPhone && await hasOwnAccount(conn, there.phone)) refuse(`This player already uses a new number in another game room. It ends in ${ending(there.phone)}. Use that one here too.`);
    if (await hasOwnAccount(conn, newPhone)) {
      // Theirs only when a change linked the two and both open with the same password: after a long
      // time an old number can belong to somebody else.
      const [[same]] = await conn.query('SELECT COUNT(DISTINCT password_hash) = 1 AND COUNT(*) = 2 AS yes FROM customers WHERE phone IN (?, ?)', [oldPhone, newPhone]);
      if (!Number(same.yes) || !await areLinked(conn, oldPhone, newPhone)) refuse('This number already has its own Play4Perks account. Two accounts cannot be joined.');
    } else {
      const moved = await recentlyMoved(newPhone, { conn });
      if (moved && moved.newPhone !== oldPhone) refuse('This number was used by another player a short time ago.');
    }
    const [saved] = await conn.query("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc) VALUES (?, ?, ?, 'pending', UTC_TIMESTAMP())", [oldPhone, newPhone, roomId]);
    return saved.insertId;
  });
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
    message: 'This game room did not approve your new phone number. Keep using your old one here, and write to them if you have a question.',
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

// Beside deleting a player: a basic user needs the box "Full control of players" for it.
const recordRouter = express.Router();
recordRouter.put('/:phone/number', requireSupervisorAuth, express.json({ limit: '1kb' }), answer('change phone by staff', async (req) => (
  changeByStaff(req, normalizePhone(req.params.phone), readNewPhone(req.body?.newPhone))
)));

module.exports = { playerRouter, staffRouter, recordRouter, phoneTables, NOT_PLAYERS, PHONE_COLUMNS };

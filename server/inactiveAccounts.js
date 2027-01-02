// "Inactive Accounts", only for the grandmaster (Damian, 2027-01-02: "a section in which I can add and remove
// disabled players from groups easily and I can also add game rooms to player accounts manually if I need to"; the
// owner: a group is a game room). Here: the players without a load for 30 days (disableRule.js), in every game room;
// who was removed from one; and who is in several. Adding a game room is in roomAssign.js.
//
// Also here: banning a phone number, in every game room at once (bans.js).
//
// Removing keeps everything the player had there, so it can be taken back: they are out of the room, as if they
// had left it, but without the line in player_room_exits that makes earlier points worth nothing (roomExit.js).
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requirePlatformOwner } = require('./roomFeatures');
const { toRoomId } = require('./gameRooms');
const { getPointsSummary, loadConfig } = require('./gameCredit');
const { earnedTierSql } = require('./tierWelcome');
const { LAST_LOAD_SQL, accountsOf, keepClock } = require('./disableRule');
const { openAccount } = require('./disabledAccounts');
const { createNotification } = require('./notificationService');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const { writeAuditLog } = require('./auditLog');
const { beginCalmly, tryAgain } = require('./busyDatabase');
const { lockLogin } = require('./oneRoom');
const { isValidUsPhone, normalizePhone } = require('./signupService');
const { isBanned } = require('./bans');
const { forgetBoard } = require('./leaderboard');

const AT_ONCE = 4; // the database has to serve the players meanwhile
const FOUND = 30;
const HERE = "a.left_at IS NULL AND a.status IN ('approved', 'pending_review')";
const REMOVED = 'a.left_at IS NOT NULL AND a.removed_by IS NOT NULL';

// Every room of these players, with what they have there. `state`: active, inactive, waiting or removed.
async function readPlayers(phones, conn = db) {
  if (!phones.length) return [];
  const [rows] = await conn.query(
    `SELECT a.phone, a.name, a.status, a.left_at IS NOT NULL AS gone, a.removed_by, a.player_id, a.player_mobile_id, a.game_room_id, room.name AS room_name, room.is_active,
            ${earnedTierSql('u')} AS tier, DATE_FORMAT(${LAST_LOAD_SQL}, '%Y-%m-%dT%H:%i:%sZ') AS last_load
     FROM applications a
     JOIN game_rooms room ON room.id = a.game_room_id
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.phone IN (?) AND ((${HERE}) OR (${REMOVED}))
     ORDER BY a.name, a.phone, a.game_room_id`, [phones]);
  const [bans] = await conn.query('SELECT phone FROM banned_phones WHERE phone IN (?)', [phones]);
  const banned = new Set(bans.map((row) => row.phone));
  const rates = new Map();
  const accounts = new Map();
  for (const id of new Set(rows.map((row) => Number(row.game_room_id)))) {
    rates.set(id, (await loadConfig(conn, id)).pointsPerDollar);
    accounts.set(id, await accountsOf(id, conn));
  }
  const players = new Map();
  for (let start = 0; start < rows.length; start += AT_ONCE) {
    const part = rows.slice(start, start + AT_ONCE);
    const points = await Promise.all(part.map((row) => getPointsSummary(row.phone, Number(row.game_room_id), conn)));
    part.forEach((row, index) => {
      const roomId = Number(row.game_room_id);
      const { available, held } = points[index];
      const account = accounts.get(roomId).get(row.phone);
      const state = Number(row.gone) ? 'removed' : row.status !== 'approved' ? 'waiting' : account?.disabled ? 'inactive' : 'active';
      if (!players.has(row.phone)) players.set(row.phone, { phone: row.phone, name: row.name, banned: banned.has(row.phone), rooms: [] });
      players.get(row.phone).rooms.push({
        id: roomId, name: row.room_name, frozen: !Number(row.is_active), state, since: state === 'inactive' ? account.disablesAt : null,
        mobileId: row.player_mobile_id || '', playerId: row.player_id ? String(row.player_id) : '',
        points: available, held, worth: Math.round((available / rates.get(roomId)) * 100) / 100, tier: row.tier || 'Bronze', lastLoad: row.last_load,
      });
    });
  }
  return [...players.values()];
}

async function phonesToShow(conn = db) {
  const [rooms] = await conn.query('SELECT id FROM game_rooms WHERE is_active = 1');
  const phones = new Set();
  for (const room of rooms) for (const [phone, account] of await accountsOf(Number(room.id), conn)) if (account.disabled) phones.add(phone);
  const [others] = await conn.query(
    `SELECT DISTINCT a.phone FROM applications a WHERE ${REMOVED}
     UNION SELECT a.phone FROM applications a WHERE ${HERE} GROUP BY a.phone HAVING COUNT(*) > 1`);
  for (const row of others) phones.add(row.phone);
  return [...phones];
}

// Anybody, by name, phone number, Mobile ID or Player ID.
async function search(text, conn = db) {
  const typed = String(text || '').trim().slice(0, 80);
  if (typed.length < 2) return [];
  const like = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
  const digits = typed.replace(/\D/g, '');
  const isPhone = digits.length > 2 && !/[a-z]/i.test(typed);
  const [rows] = await conn.query(
    `SELECT a.phone, MIN(a.name) AS name FROM applications a WHERE ((${HERE}) OR (${REMOVED}))
       AND (a.name LIKE ? OR a.player_mobile_id LIKE ? OR CAST(a.player_id AS CHAR) LIKE ?${isPhone ? ' OR a.phone LIKE ?' : ''})
     GROUP BY a.phone ORDER BY name, a.phone LIMIT ${FOUND}`,
    [like(typed), like(typed), like(typed), ...(isPhone ? [like(digits)] : [])]);
  return readPlayers(rows.map((row) => row.phone), conn);
}

const actorOf = (user) => String(user.name || user.username || 'Grandmaster').slice(0, 255);

// One database transaction: all of it is saved or nothing, and nothing when it was refused.
const inOneGo = tryAgain(async (work) => {
  const conn = await db.getConnection();
  try {
    await beginCalmly(conn);
    const done = await work(conn);
    if (done.refused) await conn.rollback(); else await conn.commit();
    return done;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
});
const no = (...refused) => ({ refused });

// Takes the player out of one room, or puts them back. Both happen once, however often they are tapped.
const change = (phone, roomId, back, user) => inOneGo(async (conn) => {
  await lockLogin(conn, phone);
  const [[row]] = await conn.query(
    `SELECT a.name, a.status, a.left_at, a.removed_by, room.name AS room, room.is_active FROM applications a JOIN game_rooms room ON room.id = a.game_room_id
     WHERE a.phone = ? AND a.game_room_id = ? FOR UPDATE`, [phone, roomId]);
  if (!row) return no(404, 'NOT_FOUND', 'The player has no account in this game room.');
  const removed = row.left_at !== null && row.removed_by !== null;
  if (back) {
    if (await isBanned(phone, conn)) return no(409, 'PHONE_BANNED', 'This phone number is banned. Lift the ban first.');
    if (!removed) return row.left_at === null && row.status === 'approved' ? {} : no(409, 'NOT_REMOVED', 'The player asked to join this game room again. Please look at Members Approval.');
    await conn.query("UPDATE applications SET status = 'approved', left_at = NULL, removed_by = NULL WHERE phone = ? AND game_room_id = ?", [phone, roomId]);
    await createNotification({
      connection: conn, gameRoomId: roomId, recipientRole: 'customer', recipientId: phone, type: 'success', eventKey: `room-back:${roomId}:${Date.now()}`,
      title: `You are back in ${row.room}`.slice(0, 255), message: 'Your points and tier are still there.', actionUrl: '/customer', metadata: { kind: 'room_back', actionLabel: 'Open' },
    });
  } else {
    if (removed) return {};
    if (row.left_at !== null || row.status !== 'approved') return no(404, 'NOT_FOUND', 'The player is not in this game room any more.');
    if (!(await accountsOf(roomId, conn)).get(phone)?.disabled) return no(409, 'NOT_INACTIVE', 'This player is active in this game room again, so they were not removed.');
    if ((await getPointsSummary(phone, roomId, conn)).held > 0) return no(409, 'CLAIM_WAITING', `A claim is waiting in ${row.room}. Finish it first.`);
    await keepClock(conn, phone, roomId);
    await conn.query("UPDATE applications SET status = 'rejected', left_at = NOW(), removed_by = ? WHERE phone = ? AND game_room_id = ?", [actorOf(user), phone, roomId]);
    // Whoever had this room open gets another one at the next sign-in.
    await conn.query('UPDATE customers SET last_game_room_id = NULL WHERE phone = ? AND last_game_room_id = ?', [phone, roomId]);
  }
  await writeAuditLog({ ...user, gameRoomId: roomId }, back ? 'player_put_back_in_room' : 'player_removed_from_room', 'customer', phone, { name: row.name, gameRoom: row.room }, conn);
  return { changed: true };
});

// Bans a number, with or without an account. Claims still waiting are turned down: the points go back, and nobody
// loads credit for them. What they had stays, so that a ban given by mistake can be taken back whole.
const ban = (phone, reason, user) => inOneGo(async (conn) => {
  const actor = actorOf(user);
  await lockLogin(conn, phone);
  const [rows] = await conn.query('SELECT a.name, a.status, a.left_at, a.game_room_id, room.name AS room FROM applications a JOIN game_rooms room ON room.id = a.game_room_id WHERE a.phone = ? ORDER BY a.game_room_id FOR UPDATE', [phone]);
  if (await isBanned(phone, conn)) return {};
  const here = rows.filter((row) => row.left_at === null && row.status !== 'rejected');
  await conn.query('INSERT INTO banned_phones (phone, name, reason, rooms, banned_by, banned_at_utc) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
    [phone, (here[0] || rows[0])?.name || null, reason, JSON.stringify(here.map((row) => ({ id: Number(row.game_room_id), status: row.status }))), actor]);
  for (const row of here) {
    const roomId = Number(row.game_room_id);
    if (row.status === 'approved') await keepClock(conn, phone, roomId);
    await conn.query("UPDATE applications SET status = 'rejected', left_at = NOW(), removed_by = ? WHERE phone = ? AND game_room_id = ?", [actor, phone, roomId]);
    await writeAuditLog({ ...user, gameRoomId: roomId }, 'player_banned', 'customer', phone, { name: row.name, gameRoom: row.room, ...(reason ? { reason } : {}) }, conn);
  }
  if (!here.length) await writeAuditLog(user, 'player_banned', 'customer', phone, reason ? { reason } : {}, conn);
  await conn.query("UPDATE game_credit_requests SET status = 'rejected', reject_reason = 'This phone number was banned.', processed_at = NOW(), processed_by = ? WHERE customer_phone = ? AND status = 'pending'", [actor, phone]);
  await conn.query("UPDATE player_phone_changes SET status = 'rejected', decided_at_utc = UTC_TIMESTAMP(), decided_by = ? WHERE (old_phone = ? OR new_phone = ?) AND status = 'pending'", [actor, phone, phone]);
  await conn.query('DELETE FROM signup_sessions WHERE phone = ?', [phone]);
  await conn.query('UPDATE customers SET last_game_room_id = NULL WHERE phone = ?', [phone]);
  return { rooms: here.map((row) => Number(row.game_room_id)) };
});

// Back to how it was: the game rooms the ban took them out of are theirs again.
const unban = (phone, user) => inOneGo(async (conn) => {
  await lockLogin(conn, phone);
  const [[row]] = await conn.query('SELECT name, rooms FROM banned_phones WHERE phone = ? FOR UPDATE', [phone]);
  if (!row) return {};
  await conn.query('DELETE FROM banned_phones WHERE phone = ?', [phone]);
  const rooms = typeof row.rooms === 'string' ? JSON.parse(row.rooms) : row.rooms;
  const back = [];
  for (const { id, status } of rooms) {
    const [done] = await conn.query('UPDATE applications SET status = ?, left_at = NULL, removed_by = NULL WHERE phone = ? AND game_room_id = ? AND left_at IS NOT NULL AND removed_by IS NOT NULL', [status, phone, id]);
    if (!done.affectedRows) continue;
    back.push(id);
    await writeAuditLog({ ...user, gameRoomId: id }, 'player_ban_lifted', 'customer', phone, { name: row.name }, conn);
  }
  if (!back.length) await writeAuditLog(user, 'player_ban_lifted', 'customer', phone, row.name ? { name: row.name } : {}, conn);
  return { rooms: back };
});

const bannedNumbers = async () => (await db.query(
  "SELECT phone, name, reason, banned_by AS `by`, DATE_FORMAT(banned_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS at, JSON_LENGTH(rooms) AS rooms FROM banned_phones ORDER BY banned_at_utc DESC, phone"))[0]
  .map((row) => ({ ...row, rooms: Number(row.rooms) }));

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const guard = (what, work) => async (req, res) => {
  try {
    return await work(req, res);
  } catch (error) {
    console.error(`${what} failed:`, error);
    return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Nothing was changed. Please try again.');
  }
};

router.get('/', guard('load inactive accounts', async (req, res) => res.json({ success: true, players: await readPlayers(await phonesToShow()), banned: await bannedNumbers() })));
// Posted, so that no name or phone number stands in an address.
router.post('/search', express.json({ limit: '1kb' }), guard('search players of all rooms', async (req, res) => res.json({ success: true, players: await search(req.body?.text) })));

// Whether this player is banned, for Player Details.
router.get('/:phone/ban', guard('load ban', async (req, res) => res.json({ success: true, banned: await isBanned(normalizePhone(req.params.phone)) })));

const setBan = (isBan) => guard('change ban', async (req, res) => {
  const phone = normalizePhone(req.params.phone);
  if (!isValidUsPhone(req.params.phone)) return refuse(res, 400, 'INVALID_PHONE', 'Enter a US phone number with 10 digits.');
  const reason = String(req.body?.reason ?? '').trim().slice(0, 255);
  const done = isBan ? await ban(phone, reason, req.user) : await unban(phone, req.user);
  for (const roomId of done.rooms || []) {
    forgetBoard(roomId);
    if (!isBan) await flagPlayerForPayfeRewards(db, phone, roomId).catch((error) => console.error('after lifting a ban:', error));
  }
  return res.json({ success: true, banned: isBan, player: (await readPlayers([phone]))[0] || null, list: await bannedNumbers() });
});
router.post('/:phone/ban', express.json({ limit: '2kb' }), setBan(true));
router.post('/:phone/unban', setBan(false));

router.post('/:phone/rooms/:id/:action', guard('change inactive account', async (req, res) => {
  const phone = normalizePhone(req.params.phone);
  const roomId = toRoomId(req.params.id);
  const { action } = req.params;
  if (!phone || !roomId || !['remove', 'back', 'open'].includes(action)) return refuse(res, 404, 'NOT_FOUND', 'This player was not found.');
  const done = action === 'open' ? await openAccount({ ...req.user, gameRoomId: roomId }, phone, roomId) : await change(phone, roomId, action === 'back', req.user);
  if (done.refused) return refuse(res, ...done.refused);
  forgetBoard(roomId);
  // Loads made meanwhile count, as after every approval; a fault here changes nothing of what was saved.
  if (action === 'back' && done.changed) await flagPlayerForPayfeRewards(db, phone, roomId).catch((error) => console.error('after putting a player back:', error));
  return res.json({ success: true, player: (await readPlayers([phone]))[0] || null });
}));

module.exports = { router, readPlayers };

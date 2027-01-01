// What only the platform owner can do with a whole game room (Damian, 2026-12-28): open it like
// its own staff, freeze it, and delete it for good. Also the private link with which a room's
// master chooses their password, so no password is ever shown or lost.
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { requireSupervisorAuth, signSupervisorToken } = require('./auth');
const { DEFAULT_GAME_ROOM_ID, requestRoomId, toRoomId } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

const LINK_DAYS = 7;
const DELETE_AFTER_DAYS = 30;
const MIN_PASSWORD = 8;
const hashOf = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const utc = (value) => (value ? `${value.replace(' ', 'T')}Z` : null);

// ---------- Reading ----------

const ROOM_SQL = `SELECT room.id, room.room_code, room.name, room.is_active,
    DATE_FORMAT(room.delete_after, '%Y-%m-%d %H:%i:%s') AS delete_after,
    (SELECT DATE_FORMAT(MAX(frozen_at), '%Y-%m-%d %H:%i:%s') FROM game_room_freezes freeze
      WHERE freeze.game_room_id = room.id AND freeze.unfrozen_at IS NULL) AS frozen_at,
    EXISTS (SELECT 1 FROM supervisors owner WHERE owner.game_room_id = room.id AND owner.is_platform_owner = 1) AS is_home,
    master.full_name AS master_name, master.username AS master_username
  FROM game_rooms room LEFT JOIN supervisors master ON master.id = (
    SELECT MIN(id) FROM supervisors WHERE game_room_id = room.id AND is_master = 1 AND is_platform_owner = 0)`;

function mapRoom(row) {
  return {
    id: Number(row.id),
    roomCode: row.room_code,
    name: row.name,
    isActive: Boolean(Number(row.is_active)),
    frozenAt: utc(row.frozen_at),
    deleteAfter: utc(row.delete_after),
    // The owner's own room, and the room of the public home page: never frozen or deleted.
    isHome: Boolean(Number(row.is_home)) || Number(row.id) === DEFAULT_GAME_ROOM_ID,
    master: row.master_username ? { name: row.master_name, username: row.master_username } : null,
  };
}

async function listRooms(conn = db) {
  const [rows] = await conn.query(`${ROOM_SQL} ORDER BY room.id`);
  return rows.map(mapRoom);
}

async function readRoom(id, conn = db) {
  const [[row]] = await conn.query(`${ROOM_SQL} WHERE room.id = ?`, [id]);
  return row ? mapRoom(row) : null;
}

// ---------- The master's password link ----------

// A new link replaces the last one. Only its hash is kept, and it works once.
async function createPasswordLink(conn, supervisorId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await conn.query(
    `REPLACE INTO staff_password_links (supervisor_id, token_hash, expires_at)
     VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ${LINK_DAYS} DAY)`,
    [supervisorId, hashOf(token)],
  );
  return token;
}

const publicRouter = express.Router();
const LINK_GONE = [404, 'LINK_GONE', 'This link was already used or is too old. Ask for a new one.'];

async function findLink(token, conn = db, lock = '') {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const [[row]] = await conn.query(
    `SELECT link.supervisor_id, staff.full_name, staff.username, staff.game_room_id, room.name AS room_name
     FROM staff_password_links link
     JOIN supervisors staff ON staff.id = link.supervisor_id AND staff.is_active = 1
     JOIN game_rooms room ON room.id = staff.game_room_id
     WHERE link.token_hash = ? AND link.expires_at > UTC_TIMESTAMP()${lock}`,
    [hashOf(token)],
  );
  return row || null;
}

publicRouter.use(express.json({ limit: '1kb' }), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

publicRouter.post('/check', async (req, res) => {
  try {
    const link = await findLink(req.body?.token);
    if (!link) return problem(res, ...LINK_GONE);
    return res.json({ success: true, name: link.full_name, username: link.username, gameRoom: link.room_name });
  } catch (error) {
    console.error('check password link failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to open this link. Please try again.');
  }
});

publicRouter.post('/', async (req, res) => {
  const password = req.body?.password;
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 200) {
    return problem(res, 400, 'INVALID_PASSWORD', `The password needs at least ${MIN_PASSWORD} characters.`);
  }
  let conn;
  try {
    if (!(await findLink(req.body.token))) return problem(res, ...LINK_GONE);
    const passwordHash = await bcrypt.hash(password, 10);
    conn = await db.getConnection();
    await conn.beginTransaction();
    const link = await findLink(req.body?.token, conn, ' FOR UPDATE');
    if (!link) {
      await conn.rollback();
      return problem(res, ...LINK_GONE);
    }
    await conn.query('UPDATE supervisors SET password_hash = ? WHERE id = ?', [passwordHash, link.supervisor_id]);
    await conn.query('DELETE FROM staff_password_links WHERE supervisor_id = ?', [link.supervisor_id]);
    await writeAuditLog(
      { id: link.supervisor_id, name: link.full_name, role: 'supervisor', gameRoomId: link.game_room_id },
      'password_chosen_from_link', 'supervisor', link.supervisor_id, { username: link.username }, conn,
    );
    await conn.commit();
    return res.json({ success: true, username: link.username });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('choose password failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to save the password. Please try again.');
  } finally {
    conn?.release();
  }
});

// ---------- Opening another room ----------

async function isOwner(id) {
  const [[row]] = await db.query('SELECT is_platform_owner FROM supervisors WHERE id = ? AND is_active = 1', [id]);
  return Boolean(Number(row?.is_platform_owner));
}

async function requireOwner(req, res, next) {
  try {
    if (req.user.role === 'supervisor' && await isOwner(req.user.id)) return next();
    return problem(res, 403, 'FORBIDDEN', 'Only a grandmaster can do this.');
  } catch (error) {
    console.error('check platform owner failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to check your account.');
  }
}

const router = express.Router();
router.use(requireSupervisorAuth, requireOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

router.get('/', async (req, res) => {
  try {
    return res.json({ success: true, gameRoomId: requestRoomId(req), rooms: await listRooms() });
  } catch (error) {
    console.error('list game rooms failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to load your game rooms.');
  }
});

// Loads the room in the path, runs the change, and answers with the room as it is now.
const change = (work) => async (req, res) => {
  const id = toRoomId(req.params.id);
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    if (id) await conn.query('SELECT id FROM game_rooms WHERE id = ? FOR UPDATE', [id]);
    const room = id ? await readRoom(id, conn) : null;
    const refused = room ? await work(room, conn, req) : [404, 'NOT_FOUND', 'Game room not found.'];
    if (Array.isArray(refused)) {
      await conn.rollback();
      return problem(res, ...refused);
    }
    await conn.commit();
    return res.json({ success: true, room: await readRoom(id), ...refused });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('change game room failed:', error);
    return problem(res, 500, 'SERVER_ERROR', 'Unable to change the game room.');
  } finally {
    conn?.release();
  }
};

const log = (req, action, room, conn, details = {}) => writeAuditLog(req.user, action, 'game_room', room.id, { room: room.name, ...details }, conn);
const HOME_ROOM = [409, 'HOME_ROOM', 'This is your main game room. It cannot be frozen or deleted.'];

router.post('/:id/switch', change(async (room, conn, req) => ({ token: signSupervisorToken({ ...req.user, gameRoomId: room.id }) })));

router.post('/:id/password-link', change(async (room, conn, req) => {
  const [[master]] = await conn.query(
    'SELECT id, username FROM supervisors WHERE game_room_id = ? AND is_master = 1 AND is_platform_owner = 0 ORDER BY id LIMIT 1',
    [room.id],
  );
  if (!master) return [409, 'NO_MASTER', 'This game room has no separate master account.'];
  const passwordToken = await createPasswordLink(conn, master.id);
  await log(req, 'master_password_link_created', room, conn, { username: master.username });
  return { passwordToken };
}));

router.post('/:id/freeze', change(async (room, conn, req) => {
  if (room.isHome) return HOME_ROOM;
  if (!room.isActive) return undefined;
  await conn.query('UPDATE game_rooms SET is_active = 0 WHERE id = ?', [room.id]);
  await conn.query('INSERT INTO game_room_freezes (game_room_id, frozen_at, frozen_by) VALUES (?, UTC_TIMESTAMP(), ?)', [room.id, req.user.username || req.user.name || '']);
  await log(req, 'game_room_frozen', room, conn);
  return undefined;
}));

router.post('/:id/unfreeze', change(async (room, conn, req) => {
  if (room.deleteAfter) return [409, 'DELETING', 'This game room is waiting to be deleted. Cancel that first.'];
  if (room.isActive) return undefined;
  await conn.query('UPDATE game_rooms SET is_active = 1 WHERE id = ?', [room.id]);
  await conn.query('UPDATE game_room_freezes SET unfrozen_at = UTC_TIMESTAMP() WHERE game_room_id = ? AND unfrozen_at IS NULL', [room.id]);
  await log(req, 'game_room_unfrozen', room, conn);
  return undefined;
}));

// Nothing is erased yet: the room stays frozen for 30 days, and until then this can be undone.
router.post('/:id/delete', express.json({ limit: '1kb' }), change(async (room, conn, req) => {
  if (room.isHome) return HOME_ROOM;
  if (room.isActive) return [409, 'NOT_FROZEN', 'Freeze the game room first.'];
  if (String(req.body?.roomCode ?? '').trim() !== room.roomCode) return [400, 'WRONG_ROOM_ID', 'That is not the ID of this game room.'];
  if (room.deleteAfter) return undefined;
  await conn.query(`UPDATE game_rooms SET delete_after = UTC_TIMESTAMP() + INTERVAL ${DELETE_AFTER_DAYS} DAY WHERE id = ?`, [room.id]);
  await log(req, 'game_room_deletion_planned', room, conn, { days: DELETE_AFTER_DAYS });
  return undefined;
}));

router.post('/:id/keep', change(async (room, conn, req) => {
  if (!room.deleteAfter) return undefined;
  await conn.query('UPDATE game_rooms SET delete_after = NULL WHERE id = ?', [room.id]);
  await log(req, 'game_room_deletion_cancelled', room, conn);
  return undefined;
}));

// ---------- Erasing a room when its 30 days are over ----------

const tablesWithRoom = `SELECT table_name AS value FROM information_schema.columns
  WHERE table_schema = DATABASE() AND column_name = 'game_room_id' AND table_name <> 'game_rooms'`;

// Runs `remove` for every table. One that other tables still point to waits for the next round.
async function deleteInRounds(tables, remove) {
  let left = tables;
  while (left.length) {
    const waiting = [];
    for (const table of left) {
      try {
        await remove(table);
      } catch (error) {
        if (error.code !== 'ER_ROW_IS_REFERENCED_2') throw error;
        waiting.push(table);
      }
    }
    if (waiting.length === left.length) throw new Error(`Cannot delete from ${waiting.map((table) => table.name || table).join(', ')}`);
    left = waiting;
  }
}

// `files` holds the names of stored pictures and attachments, by kind.
async function removeFiles(files) {
  const removers = {
    feed: require('./services/feedImageStorage').removeFeedImage,
    chat: require('./services/chatAttachmentStorage').removeChatAttachment,
    profile: require('./services/profileImageStorage').removeProfileImage,
  };
  for (const [kind, keys] of Object.entries(files)) {
    for (const key of keys) await removers[kind](key).catch((error) => console.error(`remove ${kind} file failed:`, error.message));
  }
}

// Everything of the room, in one database transaction. Players who also belong to another room
// keep their login and everything in that room. Returns the stored files to remove, or null
// when the room must not be erased (any more).
async function eraseRoom(conn, roomId) {
  const [[room]] = await conn.query(
    `SELECT id, name, room_code FROM game_rooms WHERE id = ? AND id <> ${DEFAULT_GAME_ROOM_ID} AND is_active = 0
       AND delete_after IS NOT NULL AND delete_after <= UTC_TIMESTAMP()
       AND NOT EXISTS (SELECT 1 FROM supervisors WHERE game_room_id = game_rooms.id AND is_platform_owner = 1) FOR UPDATE`,
    [roomId],
  );
  if (!room) return null;
  const column = async (sql, params = [roomId]) => (await conn.query(sql, params))[0].map((row) => row.value);
  const staff = await column('SELECT id AS value FROM supervisors WHERE game_room_id = ?');
  const players = await column('SELECT phone AS value FROM applications WHERE game_room_id = ?');
  const onlyHere = await column(
    `SELECT phone AS value FROM applications here WHERE game_room_id = ?
     AND NOT EXISTS (SELECT 1 FROM applications other WHERE other.phone = here.phone AND other.game_room_id <> here.game_room_id)`,
  );
  const files = {
    feed: [
      ...await column('SELECT image_key AS value FROM feed_images WHERE post_id IN (SELECT id FROM feed_posts WHERE game_room_id = ?)'),
      ...await column('SELECT image_key AS value FROM lounge_messages WHERE game_room_id = ? AND image_key IS NOT NULL'),
    ],
    chat: await column('SELECT attachment_key AS value FROM support_messages WHERE game_room_id = ? AND attachment_key IS NOT NULL'),
    profile: [
      ...await column('SELECT profile_image_key AS value FROM supervisors WHERE game_room_id = ? AND profile_image_key IS NOT NULL'),
      ...await column('SELECT profile_image_key AS value FROM basic_users WHERE game_room_id = ? AND profile_image_key IS NOT NULL'),
      ...(onlyHere.length ? await column('SELECT profile_image_key AS value FROM customers WHERE phone IN (?) AND profile_image_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customers other WHERE other.profile_image_key = customers.profile_image_key AND other.phone NOT IN (?))', [onlyHere, onlyHere]) : []),
    ],
  };

  // Rows that name a post, a message or a person instead of the room.
  const posts = 'SELECT id FROM feed_posts WHERE game_room_id = ?';
  await conn.query(
    `DELETE FROM feed_reports WHERE (target_type = 'post' AND target_id IN (${posts}))
       OR (target_type = 'comment' AND target_id IN (SELECT id FROM feed_comments WHERE game_room_id = ?))`,
    [roomId, roomId],
  );
  await conn.query(`DELETE FROM feed_likes WHERE post_id IN (${posts})`, [roomId]);
  await conn.query(`DELETE FROM feed_fires WHERE post_id IN (${posts})`, [roomId]);
  await conn.query(`DELETE FROM feed_images WHERE post_id IN (${posts})`, [roomId]);
  await conn.query('DELETE FROM lounge_reports WHERE message_id IN (SELECT id FROM lounge_messages WHERE game_room_id = ?)', [roomId]);
  await conn.query('DELETE FROM game_room_freezes WHERE game_room_id = ?', [roomId]);
  if (staff.length) await conn.query('DELETE FROM staff_password_links WHERE supervisor_id IN (?)', [staff]);
  await conn.query('DELETE FROM feed_seen WHERE viewer_key LIKE ?', [`%@${roomId}`]);

  // Every table with the room's number, so one added later is not forgotten.
  await deleteInRounds(await column(tablesWithRoom, []), (table) => conn.query('DELETE FROM ?? WHERE game_room_id = ?', [table, roomId]));
  if (onlyHere.length) {
    await conn.query('DELETE FROM customer_home_screen WHERE phone IN (?)', [onlyHere]);
    await conn.query('DELETE FROM push_subscriptions WHERE phone IN (?)', [onlyHere]);
    await conn.query('DELETE FROM player_passkeys WHERE phone IN (?)', [onlyHere]);
    await conn.query('DELETE FROM customers WHERE phone IN (?)', [onlyHere]);
  }
  await conn.query('UPDATE customers SET last_game_room_id = NULL WHERE last_game_room_id = ?', [roomId]);
  await conn.query('DELETE FROM game_rooms WHERE id = ?', [roomId]);
  await writeAuditLog({ name: 'Play4Perks', role: 'system', gameRoomId: DEFAULT_GAME_ROOM_ID }, 'game_room_deleted', 'game_room', roomId, {
    room: room.name, roomCode: room.room_code, players: players.length, playersKeptInOtherRooms: players.length - onlyHere.length,
  }, conn);
  return files;
}

async function eraseDueRooms() {
  const [due] = await db.query('SELECT id FROM game_rooms WHERE is_active = 0 AND delete_after IS NOT NULL AND delete_after <= UTC_TIMESTAMP()');
  for (const { id } of due) {
    const conn = await db.getConnection();
    let files = null;
    try {
      await conn.beginTransaction();
      files = await eraseRoom(conn, id);
      await conn.commit();
    } catch (error) {
      files = null;
      await conn.rollback().catch(() => {});
      console.error(`erase game room ${id} failed:`, error);
    } finally {
      conn.release();
    }
    if (files) await removeFiles(files);
  }
}

function startRoomJobs() {
  const run = () => eraseDueRooms().catch((error) => console.error('erase game rooms failed:', error));
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}

// SQL that is true when `utcTime` falls in a freeze of the room in `roomSql`.
const whileFrozenSql = (roomSql, utcTime) => `EXISTS (SELECT 1 FROM game_room_freezes freeze
  WHERE freeze.game_room_id = ${roomSql} AND ${utcTime} >= freeze.frozen_at
    AND (freeze.unfrozen_at IS NULL OR ${utcTime} < freeze.unfrozen_at))`;

module.exports = { router, publicRouter, listRooms, createPasswordLink, eraseDueRooms, startRoomJobs, whileFrozenSql, deleteInRounds, removeFiles };

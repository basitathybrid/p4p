const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requestRoomId, toRoomId } = require('./gameRooms');
const { isMasterSupervisor } = require('./homeBanners');
const { isPlatformOwner } = require('./roomFeatures');
const { effectiveAreas, readAreas, toColumns } = require('./staffAccess');
const { writeAuditLog } = require('./auditLog');
const { removeProfileImage } = require('./services/profileImageStorage');

// Each game room's master supervisor manages the room's own staff: supervisors and basic users.
// Everything here is limited to the master's own game room, which comes from their sign-in, so
// a new account always belongs to that room and staff of other rooms are never listed or changed.
// Master accounts themselves are not changed here (they use Account Settings for their password).
// Only a grandmaster (the platform owner, who works in every room) chooses who is a master, always
// for one game room. Nothing here makes a grandmaster.

const router = express.Router();

const TABLES = { supervisor: 'supervisors', basic: 'basic_users' };
const ROLE_LABEL = { supervisor: 'supervisor', basic: 'basic user' };
const labelOf = ({ role, messengerOnly, master }) => (messengerOnly ? 'messenger only' : master ? 'master' : ROLE_LABEL[role]);
const GRANDMASTER_ONLY = { success: false, code: 'GRANDMASTER_ONLY', message: 'Only a grandmaster can choose who is a master.' };

async function requireRoomMaster(req, res, next) {
  try {
    if (req.user.role === 'supervisor' && await isMasterSupervisor(req.user.id, requestRoomId(req))) return next();
    return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: "Only the room's master account can manage staff." });
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

function temporaryPassword() {
  return `${crypto.randomBytes(12).toString('base64url')}a1`;
}

function mapStaff(row, role, callerId) {
  return {
    id: Number(row.id),
    role,
    name: row.full_name,
    username: row.username,
    email: row.email,
    isMaster: role === 'supervisor' && Boolean(Number(row.is_master)),
    isGrandmaster: role === 'supervisor' && Boolean(Number(row.is_platform_owner)),
    messengerOnly: role === 'basic' && Boolean(Number(row.messenger_only)),
    ...(role === 'basic' ? { access: effectiveAreas(row) } : {}),
    isActive: Boolean(Number(row.is_active)),
    isYou: role === 'supervisor' && Number(row.id) === Number(callerId),
    createdAt: row.created_at,
  };
}

function readRole(value) {
  const role = String(value || '').trim().toLowerCase();
  return TABLES[role] ? role : null;
}

function readNewStaff(body) {
  // 'messenger': a basic user who can open nothing but the messenger.
  const messengerOnly = body?.role === 'messenger';
  // 'master': a supervisor who is also a master of this game room.
  const master = body?.role === 'master';
  const role = messengerOnly ? 'basic' : master ? 'supervisor' : readRole(body?.role);
  const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim();
  const username = String(body?.username ?? '').trim();
  const email = String(body?.email ?? '').trim().toLowerCase();
  if (!role) return { error: 'Choose the type of account.' };
  if (name.length < 2 || name.length > 255) return { error: 'Enter their full name.' };
  // A username of digits only could be mistaken for a player's phone number at sign-in.
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(username) || !/[A-Za-z]/.test(username)) {
    return { error: 'The username needs 3 to 100 letters, numbers, dots, dashes or underscores, with at least one letter.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) return { error: 'Enter a valid email address.' };
  return { role, messengerOnly, master, name, username, email };
}

const LOGIN_TAKEN = { success: false, code: 'LOGIN_TAKEN', message: 'That username or email is already used by another staff account.' };

// Finds one staff account in the caller's own room; null for any other room's account.
async function findRoomStaff(role, id, gameRoomId, conn = db) {
  const masterColumn = role === 'supervisor' ? 'is_master, is_platform_owner' : '0 AS is_master, messenger_only, access_areas';
  const [[row]] = await conn.query(
    `SELECT id, full_name, username, email, ${masterColumn}, is_active, created_at
       FROM ${TABLES[role]} WHERE id = ? AND game_room_id = ?`,
    [id, gameRoomId],
  );
  return row || null;
}

// The master's own room and its player sign-up link code, for the "share your link" box.
router.get('/room-link', requireSupervisorAuth, requireRoomMaster, async (req, res) => {
  try {
    const [[room]] = await db.query('SELECT name, room_code FROM game_rooms WHERE id = ?', [requestRoomId(req)]);
    if (!room) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Game room not found.' });
    return res.json({ success: true, room: { name: room.name, roomCode: room.room_code } });
  } catch (error) {
    console.error('load room link failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your room link.' });
  }
});

router.get('/', requireSupervisorAuth, requireRoomMaster, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [supervisors] = await db.query(
      `SELECT id, full_name, username, email, is_master, is_platform_owner, is_active, created_at
         FROM supervisors WHERE game_room_id = ? ORDER BY is_master DESC, is_active DESC, full_name`,
      [gameRoomId],
    );
    const [basicUsers] = await db.query(
      `SELECT id, full_name, username, email, 0 AS is_master, messenger_only, access_areas, is_active, created_at
         FROM basic_users WHERE game_room_id = ? ORDER BY is_active DESC, full_name`,
      [gameRoomId],
    );
    const canSetMaster = await isPlatformOwner(req.user.id);
    // Only a grandmaster sees, and chooses, in which other game rooms a supervisor helps.
    const [[rooms], [helps]] = canSetMaster ? await Promise.all([
      db.query('SELECT id, name FROM game_rooms WHERE is_active = 1 AND id <> ? ORDER BY id', [gameRoomId]),
      db.query('SELECT helps.supervisor_id, helps.game_room_id FROM supervisor_rooms helps JOIN supervisors person ON person.id = helps.supervisor_id WHERE person.game_room_id = ?', [gameRoomId]),
    ]) : [[], []];
    return res.json({
      success: true,
      canSetMaster,
      ...(canSetMaster ? { otherRooms: rooms.map((room) => ({ id: Number(room.id), name: room.name })) } : {}),
      staff: [
        ...supervisors.map((row) => ({
          ...mapStaff(row, 'supervisor', req.user.id),
          ...(canSetMaster ? { rooms: helps.filter((help) => Number(help.supervisor_id) === Number(row.id)).map((help) => Number(help.game_room_id)) } : {}),
        })),
        ...basicUsers.map((row) => mapStaff(row, 'basic', req.user.id)),
      ],
    });
  } catch (error) {
    console.error('list staff failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your staff.' });
  }
});

router.post('/', requireSupervisorAuth, requireRoomMaster, express.json({ limit: '4kb' }), async (req, res) => {
  const staff = readNewStaff(req.body);
  if (staff.error) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: staff.error });

  const gameRoomId = requestRoomId(req);
  let conn;
  try {
    if (staff.master && !(await isPlatformOwner(req.user.id))) return res.status(403).json(GRANDMASTER_ONLY);
    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    conn = await db.getConnection();
    await conn.beginTransaction();
    // Staff sign in with a username or email, so neither may belong to any other staff account,
    // in any room.
    const [[taken]] = await conn.query(
      `SELECT 1 AS taken FROM supervisors WHERE LOWER(username) IN (LOWER(?), LOWER(?)) OR LOWER(email) IN (LOWER(?), LOWER(?))
       UNION SELECT 1 FROM basic_users WHERE LOWER(username) IN (LOWER(?), LOWER(?)) OR LOWER(email) IN (LOWER(?), LOWER(?))
       LIMIT 1`,
      Array(4).fill([staff.username, staff.email]).flat(),
    );
    if (taken) {
      await conn.rollback();
      return res.status(409).json(LOGIN_TAKEN);
    }
    const columns = staff.role === 'supervisor'
      ? '(full_name, username, email, password_hash, is_master, is_platform_owner, game_room_id) VALUES (?, ?, ?, ?, ?, 0, ?)'
      : '(full_name, username, email, password_hash, game_room_id, messenger_only) VALUES (?, ?, ?, ?, ?, ?)';
    const [created] = await conn.query(
      `INSERT INTO ${TABLES[staff.role]} ${columns}`,
      staff.role === 'supervisor'
        ? [staff.name, staff.username, staff.email, passwordHash, staff.master ? 1 : 0, gameRoomId]
        : [staff.name, staff.username, staff.email, passwordHash, gameRoomId, staff.messengerOnly ? 1 : 0],
    );
    const id = Number(created.insertId);
    await writeAuditLog(req.user, 'staff_account_created', staff.role === 'supervisor' ? 'supervisor' : 'basic_user', id, {
      role: labelOf(staff), name: staff.name, username: staff.username,
    }, conn);
    await conn.commit();
    const row = await findRoomStaff(staff.role, id, gameRoomId);
    return res.status(201).json({ success: true, staff: mapStaff(row, staff.role, req.user.id), temporaryPassword: password });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json(LOGIN_TAKEN);
    console.error('create staff failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to add the staff account.' });
  } finally {
    conn?.release();
  }
});

// Loads the account named in the path, in the caller's own room only, and refuses master
// accounts (the caller's own included).
async function loadTarget(req, res) {
  const role = readRole(req.params.role);
  const id = Number(req.params.id);
  if (!role || !Number.isSafeInteger(id) || id <= 0) {
    res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Staff account not found.' });
    return null;
  }
  const row = await findRoomStaff(role, id, requestRoomId(req));
  if (!row) {
    res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Staff account not found.' });
    return null;
  }
  if (role === 'supervisor' && (Number(row.is_master) || Number(row.is_platform_owner))) {
    res.status(403).json({ success: false, code: 'MASTER_ACCOUNT', message: 'Master accounts change their own password in Account Settings and cannot be switched off or deleted here.' });
    return null;
  }
  return { role, id, row };
}

router.post('/:role/:id/reset-password', requireSupervisorAuth, requireRoomMaster, async (req, res) => {
  try {
    const target = await loadTarget(req, res);
    if (!target) return undefined;
    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    await db.query(
      `UPDATE ${TABLES[target.role]} SET password_hash = ? WHERE id = ? AND game_room_id = ?`,
      [passwordHash, target.id, requestRoomId(req)],
    );
    await writeAuditLog(req.user, 'staff_password_reset', target.role === 'supervisor' ? 'supervisor' : 'basic_user', target.id, {
      role: ROLE_LABEL[target.role], username: target.row.username,
    });
    return res.json({ success: true, temporaryPassword: password });
  } catch (error) {
    console.error('reset staff password failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to reset the password.' });
  }
});

// Switching an account off signs it out everywhere at once: every staff request checks that the
// account is still on (see requireAuth). Nothing is deleted, so it can be switched back on.
router.put('/:role/:id/active', requireSupervisorAuth, requireRoomMaster, express.json({ limit: '1kb' }), async (req, res) => {
  try {
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Say whether the account is on or off.' });
    }
    const target = await loadTarget(req, res);
    if (!target) return undefined;
    const active = req.body.active;
    await db.query(
      `UPDATE ${TABLES[target.role]} SET is_active = ? WHERE id = ? AND game_room_id = ?`,
      [active ? 1 : 0, target.id, requestRoomId(req)],
    );
    await writeAuditLog(req.user, active ? 'staff_account_switched_on' : 'staff_account_switched_off',
      target.role === 'supervisor' ? 'supervisor' : 'basic_user', target.id, {
        role: ROLE_LABEL[target.role], username: target.row.username,
      });
    const row = await findRoomStaff(target.role, target.id, requestRoomId(req));
    return res.json({ success: true, staff: mapStaff(row, target.role, req.user.id) });
  } catch (error) {
    console.error('switch staff account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the account.' });
  }
});

// A grandmaster makes a supervisor a master of the open game room, or an ordinary supervisor again.
// Every master step reads is_master from the database, so it counts at once, without signing in again.
router.put('/supervisor/:id/master', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const master = req.body?.master;
  const gameRoomId = requestRoomId(req);
  let conn;
  try {
    if (!(await isPlatformOwner(req.user.id))) return res.status(403).json(GRANDMASTER_ONLY);
    if (typeof master !== 'boolean') return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Say whether this person is a master.' });
    const id = Number(req.params.id);
    conn = await db.getConnection();
    await conn.beginTransaction();
    const row = Number.isSafeInteger(id) && id > 0 ? await findRoomStaff('supervisor', id, gameRoomId, conn) : null;
    const refuse = async (status, code, message) => { await conn.rollback(); return res.status(status).json({ success: false, code, message }); };
    if (!row) return await refuse(404, 'NOT_FOUND', 'Staff account not found.');
    if (Number(row.is_platform_owner)) return await refuse(409, 'GRANDMASTER', 'A grandmaster already controls every game room.');
    if (master && !Number(row.is_active)) return await refuse(409, 'SWITCHED_OFF', 'Switch this account on first.');
    if (Boolean(Number(row.is_master)) !== master) {
      await conn.query('UPDATE supervisors SET is_master = ? WHERE id = ? AND game_room_id = ? AND is_platform_owner = 0', [master ? 1 : 0, id, gameRoomId]);
      await writeAuditLog(req.user, master ? 'staff_master_given' : 'staff_master_removed', 'supervisor', id, { name: row.full_name, username: row.username }, conn);
    }
    await conn.commit();
    return res.json({ success: true, staff: mapStaff({ ...row, is_master: master ? 1 : 0 }, 'supervisor', req.user.id) });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('change master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the account.' });
  } finally {
    conn?.release();
  }
});

// A grandmaster chooses the other game rooms a supervisor helps in: they then see those rooms' chats and
// game credit requests besides their own (staffRooms.js), nothing else of them. It counts at once.
router.put('/supervisor/:id/rooms', requireSupervisorAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const own = requestRoomId(req);
  let conn;
  try {
    if (!(await isPlatformOwner(req.user.id))) return res.status(403).json({ ...GRANDMASTER_ONLY, message: 'Only a grandmaster can choose the game rooms of a supervisor.' });
    const asked = Array.isArray(req.body?.rooms) ? [...new Set(req.body.rooms.map(toRoomId))] : null;
    if (!asked || asked.length > 200 || asked.some((id) => !id || id === own)) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose the game rooms again.' });
    const id = Number(req.params.id);
    conn = await db.getConnection();
    await conn.beginTransaction();
    const refuse = async (status, code, message) => { await conn.rollback(); return res.status(status).json({ success: false, code, message }); };
    const row = Number.isSafeInteger(id) && id > 0 ? await findRoomStaff('supervisor', id, own, conn) : null;
    if (!row) return await refuse(404, 'NOT_FOUND', 'Staff account not found.');
    if (Number(row.is_platform_owner)) return await refuse(409, 'GRANDMASTER', 'A grandmaster already works in every game room.');
    const [rooms] = asked.length ? await conn.query('SELECT id, name FROM game_rooms WHERE is_active = 1 AND id IN (?) ORDER BY id', [asked]) : [[]];
    if (rooms.length !== asked.length) return await refuse(409, 'ROOM_CLOSED', 'One of these game rooms is closed. Please open this page again.');
    const [before] = await conn.query('SELECT helps.game_room_id AS id, room.name FROM supervisor_rooms helps JOIN game_rooms room ON room.id = helps.game_room_id WHERE helps.supervisor_id = ? FOR UPDATE', [id]);
    const gone = before.filter((room) => !asked.includes(Number(room.id))).map((room) => Number(room.id));
    const added = asked.filter((roomId) => !before.some((room) => Number(room.id) === roomId));
    if (gone.length) {
      await conn.query('DELETE FROM supervisor_rooms WHERE supervisor_id = ? AND game_room_id IN (?)', [id, gone]);
      await conn.query("DELETE FROM notifications WHERE recipient_role = 'supervisor' AND recipient_id = ? AND game_room_id = ? AND JSON_EXTRACT(metadata, '$.roomId') IN (?)", [String(id), own, gone]);
    }
    if (added.length) await conn.query('INSERT INTO supervisor_rooms (supervisor_id, game_room_id, assigned_by) VALUES ?', [added.map((roomId) => [id, roomId, String(req.user.name || req.user.username || '').slice(0, 255) || null])]);
    if (gone.length || added.length) {
      const names = (list) => list.map((room) => room.name).join(', ') || 'none';
      await writeAuditLog(req.user, 'staff_rooms_changed', 'supervisor', id, { name: row.full_name, username: row.username, before: names(before), after: names(rooms) }, conn);
    }
    await conn.commit();
    return res.json({ success: true, staff: { ...mapStaff(row, 'supervisor', req.user.id), rooms: rooms.map((room) => Number(room.id)) } });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('change supervisor game rooms failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the game rooms.' });
  } finally {
    conn?.release();
  }
});

// The master chooses what a basic user of their room may open. It counts at once (requireAuth asks
// the database on every request).
router.put('/basic/:id/access', requireSupervisorAuth, requireRoomMaster, express.json({ limit: '4kb' }), async (req, res) => {
  const areas = readAreas(req.body?.access);
  if (!areas) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose at least one page. To stop someone completely, use Switch off.' });
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const id = Number(req.params.id);
    const row = Number.isSafeInteger(id) && id > 0 ? await findRoomStaff('basic', id, requestRoomId(req), conn) : null;
    if (!row) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Staff account not found.' });
    }
    const { messengerOnly, accessAreas } = toColumns(areas);
    await conn.query('UPDATE basic_users SET messenger_only = ?, access_areas = ? WHERE id = ? AND game_room_id = ?', [messengerOnly, accessAreas, row.id, requestRoomId(req)]);
    await writeAuditLog(req.user, 'staff_access_changed', 'basic_user', row.id, { username: row.username, before: effectiveAreas(row).join(', '), after: areas.join(', ') }, conn);
    await conn.commit();
    return res.json({ success: true, staff: mapStaff({ ...row, messenger_only: messengerOnly, access_areas: accessAreas }, 'basic', req.user.id) });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('change staff access failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the access.' });
  } finally {
    conn?.release();
  }
});

// Deleting removes the account for good, with its notices and profile picture. What the person
// did stays on record: audit-log entries and feed posts keep their name. The caller's own
// account and master accounts cannot be deleted (loadTarget refuses them).
router.delete('/:role/:id', requireSupervisorAuth, requireRoomMaster, async (req, res) => {
  try {
    const target = await loadTarget(req, res);
    if (!target) return undefined;
    const gameRoomId = requestRoomId(req);
    const [[image]] = await db.query(
      `SELECT profile_image_key FROM ${TABLES[target.role]} WHERE id = ? AND game_room_id = ?`,
      [target.id, gameRoomId],
    );
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query(
        `DELETE FROM ${TABLES[target.role]} WHERE id = ? AND game_room_id = ?`,
        [target.id, gameRoomId],
      );
      if (!result.affectedRows) {
        await conn.rollback();
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Staff account not found.' });
      }
      await conn.query(
        'DELETE FROM notifications WHERE recipient_role = ? AND recipient_id = ? AND game_room_id = ?',
        [target.role, String(target.id), gameRoomId],
      );
      await writeAuditLog(req.user, 'staff_account_deleted', target.role === 'supervisor' ? 'supervisor' : 'basic_user', target.id, {
        role: ROLE_LABEL[target.role], name: target.row.full_name, username: target.row.username,
      }, conn);
      await conn.commit();
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
    if (image?.profile_image_key) {
      await removeProfileImage(image.profile_image_key).catch((error) => console.error('remove deleted staff picture failed:', error));
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('delete staff failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to delete the staff account.' });
  }
});

module.exports = { router };

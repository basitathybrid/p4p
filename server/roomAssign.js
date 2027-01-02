// The grandmaster puts a player in a game room himself, and then deletes their other account (Damian,
// 2027-01-02: "Add a button that allows me to assign gamerooms to players. Only on grandmaster account. Then I
// can assign them and delete other account"). A player can also add a room themselves (oneRoom.js); this moves them.
// With `keep` the room is only added (Inactive Accounts, 2027-01-02): what they have elsewhere stays there, as when
// players add a room themselves.
// Otherwise what the player had elsewhere comes along, since deleting the other account erases it: their points, the
// higher tier, the $25 that unlocks claims, and their verified birthday. Deposits stay where they were made.
const express = require('express');
const crypto = require('crypto');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requirePlatformOwner } = require('./roomFeatures');
const { toRoomId } = require('./gameRooms');
const { getPointsSummary, loadConfig } = require('./gameCredit');
const { bonusStatus } = require('./bonusRules');
const { earnedTierSql, giveFreeDays } = require('./tierWelcome');
const { LAST_LOAD_SQL, keepClock } = require('./disableRule');
const { flagPlayerForPayfeRewards } = require('./payfeRewards');
const { recentlyMoved } = require('./movedPhones');
const { createNotification } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { beginCalmly, tryAgain } = require('./busyDatabase');
const { lockLogin } = require('./oneRoom');
const { isBanned } = require('./bans');
const { normalizePhone } = require('./signupService');
const { removePlayer } = require('./playerRemoval');
const { removeFiles } = require('./roomOwner');
const { forgetBoard } = require('./leaderboard');

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const rank = (tier) => Math.max(0, TIERS.indexOf(tier));
const shown = (points) => `${points.toLocaleString('en-US')} ${points === 1 ? 'point' : 'points'}`;
const isHere = (row) => Boolean(row) && row.left_at === null && row.status !== 'rejected';

// Pure: points of one room in points of another, with the same value in dollars; a part of a point rounds up.
const convert = (points, from, to) => Math.ceil((points * to) / from);

// Pure: the IDs typed for a room the player is new in, or what is wrong with them.
function readIds(body, current) {
  const mobileId = String(body?.mobileId ?? '').trim() || String(current?.player_mobile_id || '').trim();
  const playerId = String(body?.playerId ?? '').trim() || String(current?.player_id ?? '').trim();
  if (!mobileId || !playerId) return { error: 'Enter the Mobile ID and the Player ID the player has in this game room.' };
  if (mobileId.length > 64) return { error: 'The Mobile ID can have up to 64 characters.' };
  if (!/^\d{1,19}$/.test(playerId)) return { error: 'The Player ID can only have digits.' };
  return { mobileId, playerId };
}

async function standing(phone, conn = db) {
  const [rows] = await conn.query(
    `SELECT room.id, room.name, room.is_active, a.status, a.left_at, a.name AS player, a.player_mobile_id, a.player_id, ${earnedTierSql('u')} AS tier,
            IF(a.phone IS NULL, NULL, DATE_FORMAT(${LAST_LOAD_SQL}, '%Y-%m-%dT%H:%i:%sZ')) AS last_load
     FROM game_rooms room LEFT JOIN applications a ON a.game_room_id = room.id AND a.phone = ?
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id ORDER BY room.id`, [phone]);
  const known = rows.filter((row) => row.player);
  if (!known.length) return null;
  const rooms = [];
  for (const row of rows) {
    const here = isHere(row);
    if (!here && !Number(row.is_active)) continue;
    const room = { id: Number(row.id), name: row.name, frozen: !Number(row.is_active), member: here ? row.status : null, mobileId: '', playerId: '', points: 0, held: 0, worth: 0, tier: 'Bronze', lastLoad: null };
    if (here) {
      const [{ available, held }, { pointsPerDollar }] = [await getPointsSummary(phone, room.id, conn), await loadConfig(conn, room.id)];
      Object.assign(room, {
        mobileId: row.player_mobile_id || '', playerId: row.player_id ? String(row.player_id) : '', points: available, held,
        worth: Math.round((available / pointsPerDollar) * 100) / 100, tier: row.tier || 'Bronze', lastLoad: row.last_load,
      });
    }
    rooms.push(room);
  }
  return { phone, name: (rows.find(isHere) || known[0]).player, rooms };
}

// Everything happens together or not at all.
const assign = tryAgain(async (phone, roomId, body, user) => {
  const conn = await db.getConnection();
  try {
    await beginCalmly(conn);
    const done = await assignInside(conn, phone, roomId, body, user);
    if (done.refused) await conn.rollback(); else await conn.commit();
    return done;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
});

async function assignInside(conn, phone, roomId, body, user) {
  const no = (...refused) => ({ refused });
  const actor = String(user.name || user.username || 'Grandmaster').slice(0, 255);
  await lockLogin(conn, phone);
  // A claim locks the same rows, so points cannot be claimed and moved at the same moment.
  const [all] = await conn.query('SELECT * FROM applications WHERE phone = ? ORDER BY game_room_id FOR UPDATE', [phone]);
  const [[room]] = await conn.query('SELECT id, name, is_active FROM game_rooms WHERE id = ?', [roomId]);
  if (!all.length) return no(404, 'NOT_FOUND', 'This player was not found.');
  if (!room) return no(404, 'ROOM_NOT_FOUND', 'This game room was not found.');
  if (!Number(room.is_active)) return no(409, 'ROOM_FROZEN', `${room.name} is frozen. Open it first, or choose another game room.`);

  if (await isBanned(phone, conn)) return no(409, 'PHONE_BANNED', 'This phone number is banned. Lift the ban first.');

  const target = all.find((row) => Number(row.game_room_id) === roomId);
  const keep = body?.keep === true;
  if (keep && isHere(target) && target.status === 'approved') return no(409, 'ALREADY_MEMBER', `The player is already in ${room.name}.`);
  const elsewhere = all.filter((row) => Number(row.game_room_id) !== roomId && isHere(row));
  const others = keep ? [] : elsewhere;
  for (const row of others) {
    const { held } = await getPointsSummary(phone, Number(row.game_room_id), conn);
    if (held > 0) {
      const [[there]] = await conn.query('SELECT name FROM game_rooms WHERE id = ?', [row.game_room_id]);
      return no(409, 'CLAIM_WAITING', `A claim of ${shown(held)} is waiting in ${there.name}. Finish it first, then assign the game room.`);
    }
  }

  const isNew = !isHere(target);
  const approve = isNew || target.status !== 'approved';
  if (approve) {
    const ids = readIds(body, isNew ? null : target);
    if (ids.error) return no(400, 'VALIDATION_ERROR', ids.error);
    if (isNew) {
      if (!target && await recentlyMoved(phone, { conn, gameRoomId: roomId })) return no(409, 'NUMBER_CHANGED', `A player of ${room.name} had this number until a short time ago, and plays there with a new number now.`);
      const from = elsewhere[0] || all[0];
      await conn.query(
        `INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, player_id, facebook, instagram, telegram,
           status, submitted_at, signed_up_at_utc, reviewed_at, review_decision, review_reviewer)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', NOW(), UTC_TIMESTAMP(), NOW(), 'approved', ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), email = VALUES(email), player_mobile_id = VALUES(player_mobile_id), player_id = VALUES(player_id), status = 'approved',
           submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP(), id_needed = 1, left_at = NULL, removed_by = NULL, details_sent_at = NULL,
           reviewed_at = NOW(), review_decision = 'approved', review_reviewer = VALUES(review_reviewer)`,
        [phone, roomId, from.profile_id, from.name, from.email, ids.mobileId, ids.playerId, from.facebook, from.instagram, from.telegram, actor]);
    } else {
      await conn.query("UPDATE applications SET status = 'approved', player_mobile_id = ?, player_id = ?, reviewed_at = NOW(), review_decision = 'approved', review_reviewer = ? WHERE phone = ? AND game_room_id = ?",
        [ids.mobileId, ids.playerId, actor, phone, roomId]);
    }
  }
  await conn.query('INSERT IGNORE INTO customer_usage (phone, game_room_id) VALUES (?, ?)', [phone, roomId]);

  const tierOf = async (id) => (await conn.query(`SELECT ${earnedTierSql('')} AS tier FROM customer_usage WHERE phone = ? AND game_room_id = ?`, [phone, id]))[0][0]?.tier || 'Bronze';
  const { pointsPerDollar: rate } = await loadConfig(conn, roomId);
  let moved = 0;
  let best = 'Bronze';
  let unlocked = false;
  const from = [];
  for (const row of others) {
    const id = Number(row.game_room_id);
    const mine = [phone, id];
    // Only an approved account has anything to bring.
    if (row.status !== 'approved') continue;
    from.push(id);
    const [{ available }, { pointsPerDollar }, bonus, tier] = [await getPointsSummary(phone, id, conn), await loadConfig(conn, id), await bonusStatus(conn, phone, id), await tierOf(id)];
    if (available > 0) {
      const points = convert(available, pointsPerDollar, rate);
      // Out of one room and into the other, each in its own row: deleting one account leaves the other's points alone.
      await conn.query('INSERT INTO moved_points (game_room_id, phone, points, other_room_id, moved_by) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)',
        [id, phone, -available, roomId, actor, roomId, phone, points, id, actor]);
      moved += points;
    }
    if (rank(tier) > rank(best)) best = tier;
    unlocked ||= bonus.enough;
    // Who was verified there, or never had to be, does not pay for a second ID check here.
    if (!bonus.idCheck) await conn.query('UPDATE applications SET id_needed = 0 WHERE phone = ? AND game_room_id = ?', [phone, roomId]);
    await conn.query(
      `INSERT IGNORE INTO customer_birthdays (customer_phone, game_room_id, date_of_birth, verified_at, verified_by)
       SELECT customer_phone, ?, date_of_birth, verified_at, verified_by FROM customer_birthdays WHERE customer_phone = ? AND game_room_id = ?`, [roomId, ...mine]);
    // This year's Birthday Freeplay goes along, so nobody gets it twice.
    await conn.query('UPDATE IGNORE birthday_freeplay_grants SET game_room_id = ? WHERE customer_phone = ? AND game_room_id = ?', [roomId, ...mine]);
  }
  if (unlocked && !(await bonusStatus(conn, phone, roomId)).enough) await conn.query('INSERT IGNORE INTO bonus_unlocks (phone, game_room_id, unlocked_by) VALUES (?, ?, ?)', [phone, roomId, actor]);
  const lifted = rank(best) > rank(await tierOf(roomId)) ? best : null;
  if (lifted) await conn.query('UPDATE customer_usage SET tier_override = ?, tier_override_up = 1, tier_override_by = ? WHERE phone = ? AND game_room_id = ?', [lifted, actor, phone, roomId]);

  if (!keep) await conn.query('UPDATE customers SET last_game_room_id = ?, choose_room_on_login = 1 WHERE phone = ?', [roomId, phone]);
  if (approve || moved) {
    await createNotification({
      connection: conn, gameRoomId: roomId, recipientRole: 'customer', recipientId: phone, type: 'success', eventKey: `room-assigned:${crypto.randomUUID()}`,
      title: (keep ? `You are in ${room.name} now` : `Your game room is ${room.name}`).slice(0, 255),
      message: keep ? 'The team added this game room to your account. Your other game rooms stay as they are.' : `${moved ? `Your ${shown(moved)} are here now. ` : ''}Please send your new loads to ${room.name}.`,
      actionUrl: '/customer', metadata: { kind: 'room_assigned', actionLabel: 'Open' },
    });
    await writeAuditLog({ ...user, gameRoomId: roomId }, 'player_assigned_to_room', 'customer', phone, { gameRoom: room.name, points: moved, ...(lifted ? { newTier: lifted } : {}) }, conn);
  }
  return { approve, moved, lifted, from };
}

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const guard = (what, work) => async (req, res) => {
  try {
    return await work(req, res, normalizePhone(req.params.phone));
  } catch (error) {
    console.error(`${what} failed:`, error);
    return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Nothing was changed. Please try again.');
  }
};

router.get('/:phone', guard('load player rooms', async (req, res, phone) => {
  const player = await standing(phone);
  return player ? res.json({ success: true, ...player }) : refuse(res, 404, 'NOT_FOUND', 'This player was not found.');
}));

router.post('/:phone', express.json({ limit: '2kb' }), guard('assign game room', async (req, res, phone) => {
  const roomId = toRoomId(req.body?.roomId);
  if (!roomId) return refuse(res, 400, 'VALIDATION_ERROR', 'Choose a game room.');
  const done = await assign(phone, roomId, req.body, req.user);
  if (done.refused) return refuse(res, ...done.refused);
  for (const id of [roomId, ...done.from]) forgetBoard(id);
  // As after every approval: saved on its own, so a fault here never takes the player out of the room again.
  if (done.approve) {
    try {
      await keepClock(db, phone, roomId);
      await giveFreeDays(db, roomId, { phone });
      await flagPlayerForPayfeRewards(db, phone, roomId);
    } catch (error) { console.error('after assigning a game room:', error); }
  }
  return res.json({ success: true, moved: done.moved, tier: done.lifted, ...await standing(phone) });
}));

// Deletes the account in one game room, only while the player is approved in another.
router.delete('/:phone/rooms/:id', guard('delete other account', async (req, res, phone) => {
  const roomId = toRoomId(req.params.id);
  const conn = await db.getConnection();
  let removed;
  try {
    await conn.beginTransaction();
    await lockLogin(conn, phone);
    const [all] = await conn.query('SELECT game_room_id, status, left_at FROM applications WHERE phone = ? ORDER BY game_room_id FOR UPDATE', [phone]);
    const problem = !all.some((row) => Number(row.game_room_id) === roomId && isHere(row)) ? [404, 'NOT_FOUND', 'The player has no account in this game room any more.']
      : !all.some((row) => Number(row.game_room_id) !== roomId && isHere(row) && row.status === 'approved') ? [409, 'ONLY_ACCOUNT', 'This is the player’s only account. Assign another game room first.']
      : (await getPointsSummary(phone, roomId, conn)).held > 0 ? [409, 'CLAIM_WAITING', 'A claim is waiting in this game room. Finish it first.'] : null;
    if (problem) { await conn.rollback(); return refuse(res, ...problem); }
    removed = await removePlayer(conn, phone, roomId, { ...req.user, gameRoomId: roomId });
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
  forgetBoard(roomId);
  await removeFiles(removed.files).catch((error) => console.error('delete files of other account:', error));
  return res.json({ success: true, ...await standing(phone) });
}));

module.exports = { router, convert, readIds };

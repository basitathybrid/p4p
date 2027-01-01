// Points a grandmaster gives a player by hand (Damian, 2027-01-01: "Add me the ability to add points
// manually"; the owner: "only for grand master please"). They count in the player's balance at once, also
// outside a Bronze player's limit for free rewards; claiming them still needs what every claim needs.
// Points given by mistake can be taken back while the player still has them.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requirePlatformOwner } = require('./roomFeatures');
const { leftSql, requestRoomId } = require('./gameRooms');
const { getPointsSummary, loadConfig } = require('./gameCredit');
const { createNotification } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { forgetBoard } = require('./leaderboard');

const MAX_DOLLARS = 1000; // one slip of the finger must not be worth more than this
const MAX_NOTE = 120;
const LIST = 10;

// Pure: what came from the page, or what is wrong with it.
function readGift(body, pointsPerDollar) {
  const { points, key } = body || {};
  const most = MAX_DOLLARS * pointsPerDollar;
  if (!Number.isSafeInteger(points) || points < 1) return { error: 'Enter how many points to add, a whole number.' };
  if (points > most) return { error: `You can add up to ${most.toLocaleString('en-US')} points at once.` };
  const note = String(body.note ?? '').replace(/\s+/g, ' ').trim();
  if (note.length > MAX_NOTE) return { error: `The reason can have up to ${MAX_NOTE} letters.` };
  if (!/^[\w-]{8,64}$/.test(String(key || ''))) return { error: 'Please close this box, open it again and try once more.' };
  return { points, note, key };
}

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const actorOf = (req) => String(req.user.name || req.user.username || 'Grandmaster').slice(0, 255);

const findPlayer = async (conn, phone, roomId, lock = '') => {
  const [[player]] = await conn.query(`SELECT name FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved' AND left_at IS NULL${lock}`, [phone, roomId]);
  return player;
};

async function standing(phone, roomId, conn = db) {
  const [{ available }, { pointsPerDollar }, [rows]] = await Promise.all([
    getPointsSummary(phone, roomId), loadConfig(db, roomId),
    conn.query(`SELECT id, points, note, status, given_by, created_at FROM manual_points WHERE phone = ? AND game_room_id = ?
      AND created_at > ${leftSql('left_at', 'manual_points.phone', 'manual_points.game_room_id')} ORDER BY id DESC LIMIT ${LIST}`, [phone, roomId]),
  ]);
  return {
    available, pointsPerDollar, most: MAX_DOLLARS * pointsPerDollar,
    given: rows.map((row) => ({ id: Number(row.id), points: Number(row.points), note: row.note, by: row.given_by, at: row.created_at, takenBack: row.status !== 'given' })),
  };
}

const withPlayer = (work) => async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const roomId = requestRoomId(req);
    const { phone } = req.params;
    // The same row a claim locks, so points cannot be claimed and taken back at the same moment.
    const player = await findPlayer(conn, phone, roomId, ' FOR UPDATE');
    const problem = player ? await work({ req, conn, roomId, phone }) : [404, 'NOT_FOUND', 'Only an approved player of this game room can get points.'];
    if (problem) { await conn.rollback(); return refuse(res, ...problem); }
    await conn.commit();
    forgetBoard(roomId);
    return res.json({ success: true, ...await standing(phone, roomId) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('points by hand failed:', error);
    return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
  } finally {
    conn.release();
  }
};

router.get('/players/:phone', async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    if (!(await findPlayer(db, req.params.phone, roomId))) return refuse(res, 404, 'NOT_FOUND', 'Only an approved player of this game room can get points.');
    return res.json({ success: true, ...await standing(req.params.phone, roomId) });
  } catch (error) {
    console.error('load points by hand failed:', error);
    return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
  }
});

router.post('/players/:phone', express.json({ limit: '2kb' }), withPlayer(async ({ req, conn, roomId, phone }) => {
  const gift = readGift(req.body, (await loadConfig(conn, roomId)).pointsPerDollar);
  if (gift.error) return [400, 'VALIDATION_ERROR', gift.error];
  // Each opened box has its own key: a second tap, or a retry after a bad connection, adds nothing more.
  const [added] = await conn.query('INSERT IGNORE INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (?, ?, ?, ?, ?, ?)',
    [roomId, phone, gift.points, gift.note, actorOf(req), gift.key]);
  if (!added.affectedRows) {
    const [[same]] = await conn.query('SELECT phone, game_room_id, points FROM manual_points WHERE request_key = ?', [gift.key]);
    return same && same.phone === phone && Number(same.game_room_id) === Number(roomId) && Number(same.points) === gift.points ? null : [409, 'USED', 'Please close this box, open it again and try once more.'];
  }
  const shown = gift.points.toLocaleString('en-US');
  await writeAuditLog(req.user, 'points_added_by_hand', 'customer', phone, { points: gift.points, ...(gift.note ? { message: gift.note } : {}) }, conn);
  await createNotification({
    connection: conn, gameRoomId: roomId, recipientRole: 'customer', recipientId: phone, type: 'success', eventKey: `manual-points:${added.insertId}`,
    title: `You got ${shown} ${gift.points === 1 ? 'point' : 'points'} 🎉`, message: gift.note || 'A gift from your game room.',
    actionUrl: '/customer/game-credit', metadata: { kind: 'points', actionLabel: 'See my points' },
  });
  return null;
}));

router.post('/players/:phone/:id/take-back', withPlayer(async ({ req, conn, roomId, phone }) => {
  const [[gift]] = await conn.query('SELECT id, points, status FROM manual_points WHERE id = ? AND phone = ? AND game_room_id = ? FOR UPDATE', [Number(req.params.id) || 0, phone, roomId]);
  if (!gift) return [404, 'NOT_FOUND', 'These points were not found.'];
  if (gift.status !== 'given') return null;
  const { available } = await getPointsSummary(phone, roomId, conn);
  if (available < Number(gift.points)) return [409, 'USED', 'The player has already used these points, so they cannot be taken back.'];
  await conn.query("UPDATE manual_points SET status = 'taken_back', taken_back_by = ?, taken_back_at = NOW() WHERE id = ?", [actorOf(req), gift.id]);
  await writeAuditLog(req.user, 'points_by_hand_taken_back', 'customer', phone, { points: Number(gift.points) }, conn);
  return null;
}));

module.exports = { router, readGift, MAX_DOLLARS };

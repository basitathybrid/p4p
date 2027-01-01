// Members Approval, the same way as the Game Credit requests (Damian, 2027-01-01: "For member approvals let's
// replicate the Game credit page ... to seamlessly have managers access requests"): one list for every game room
// the person works in, with Pending, Approved and Rejected and a search. A basic user the room's master chose
// for it only sees who waits in their own room.
const express = require('express');
const db = require('./db');
const { requireAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { chosenRoom, roomIdsOf, searchDigits, searchWords, staffRooms, staffTitle } = require('./staffRooms');

const STATUSES = { pending: 'pending_review', approved: 'approved', rejected: 'rejected' };
const ROWS = 300;

const mayApprove = (req, res, next) => requireAuth(['supervisor', 'basic'])(req, res, () => (
  req.user.role === 'supervisor' || req.staffAccess?.includes('approve_players')
    ? next()
    : res.status(403).json({ success: false, code: 'NO_ACCESS', message: 'Your account cannot approve players. Please ask your game room’s master.' })));

const time = (value) => (value ? new Date(value).getTime() : null);
const formatPlayer = (row) => ({
  phone: row.phone,
  name: row.name,
  email: row.email,
  playerMobileId: row.player_mobile_id,
  playerId: row.player_id,
  facebook: row.facebook,
  instagram: row.instagram,
  telegram: row.telegram,
  status: row.status,
  submittedAt: time(row.submitted_at),
  waitingSeconds: Math.max(0, Number(row.waiting_seconds) || 0),
  detailsSentAt: time(row.details_sent_at),
  reviewedAt: time(row.reviewed_at),
  reviewer: row.review_reviewer,
  room: { id: Number(row.game_room_id), name: row.room_name },
});

// `handlers` are the steps index.js already has for one application: they check, save and write the audit log.
function memberApprovals({ requirePlayerInRoom, onlyWaiting, openApplication, saveApplication, decideOnApplication }) {
  const router = express.Router();
  const inRoom = chosenRoom(null);
  const basicOnlyWaiting = (req, res, next) => (req.user.role === 'basic' ? onlyWaiting(req, res, next) : next());
  const one = [mayApprove, inRoom, requirePlayerInRoom, basicOnlyWaiting];
  // The same player can wait in several rooms with one phone number, so a change always names its room: never
  // "all", and never left out, which would quietly mean the person's own room.
  const namesRoom = (req, res, next) => (/^\d+$/.test(String(req.query.room ?? ''))
    ? next()
    : res.status(400).json({ success: false, code: 'ROOM_NEEDED', message: 'Please refresh the page and try again.' }));
  const failed = (res, what, error) => {
    console.error(`${what} failed:`, error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load applications.' });
  };
  const waitingIn = async (roomIds) => {
    const [rows] = await db.query("SELECT game_room_id, COUNT(*) AS total FROM applications WHERE game_room_id IN (?) AND status = 'pending_review' AND left_at IS NULL GROUP BY game_room_id", [roomIds]);
    return new Map(rows.map((row) => [Number(row.game_room_id), Number(row.total)]));
  };

  // The game rooms this person may open here, with how many players wait in each.
  router.get('/rooms', mayApprove, async (req, res) => {
    try {
      const [rooms, title] = await Promise.all([staffRooms(req, null), staffTitle(req)]);
      const waiting = await waitingIn(rooms.map((room) => room.id));
      return res.json({ success: true, title, ownRoomId: requestRoomId(req), rooms: rooms.map((room) => ({ ...room, count: waiting.get(room.id) || 0 })) });
    } catch (error) {
      return failed(res, 'load approval rooms', error);
    }
  });

  // The number on the menu and the tile.
  router.get('/summary', mayApprove, inRoom, async (req, res) => {
    try {
      const waiting = await waitingIn(roomIdsOf(req));
      return res.json({ success: true, pending: [...waiting.values()].reduce((sum, count) => sum + count, 0) });
    } catch (error) {
      return failed(res, 'load approval summary', error);
    }
  });

  router.get('/', mayApprove, inRoom, async (req, res) => {
    try {
      const filter = req.user.role === 'supervisor' && Object.hasOwn(STATUSES, String(req.query.status)) ? String(req.query.status) : 'pending';
      const rooms = roomIdsOf(req);
      const words = searchWords(req.query.q);
      const digits = searchDigits(req.query.q);
      const found = words.map(() => " AND CONCAT_WS(' ', a.name, a.phone, a.email, a.player_mobile_id, a.player_id) LIKE ?").join('');
      const search = words.length ? ` AND ((1 = 1${found})${digits ? ' OR a.phone LIKE ?' : ''})` : '';
      const [[rows], [countRows]] = await Promise.all([
        db.query(
          `SELECT a.*, room.name AS room_name, TIMESTAMPDIFF(SECOND, a.submitted_at, NOW()) AS waiting_seconds
           FROM applications a JOIN game_rooms room ON room.id = a.game_room_id
           WHERE a.game_room_id IN (?) AND a.status = ? AND a.left_at IS NULL${search}
           ORDER BY ${filter === 'pending' ? 'a.submitted_at ASC' : 'a.reviewed_at DESC'}, a.phone LIMIT ${ROWS}`,
          [rooms, STATUSES[filter], ...words, ...(words.length && digits ? [digits] : [])],
        ),
        db.query('SELECT status, COUNT(*) AS total FROM applications WHERE game_room_id IN (?) AND left_at IS NULL GROUP BY status', [rooms]),
      ]);
      const totals = new Map(countRows.map((row) => [row.status, Number(row.total)]));
      const counts = Object.fromEntries(Object.entries(STATUSES).map(([name, status]) => [name, totals.get(status) || 0]));
      return res.json({ success: true, applications: rows.map(formatPlayer), counts: req.user.role === 'supervisor' ? counts : { pending: counts.pending } });
    } catch (error) {
      return failed(res, 'list approvals', error);
    }
  });

  router.get('/:phone', ...one, openApplication);
  router.patch('/:phone', namesRoom, ...one, saveApplication);
  router.post('/:phone/decision', namesRoom, ...one, decideOnApplication);
  return router;
}

module.exports = { memberApprovals };

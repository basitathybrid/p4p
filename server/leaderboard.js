// The leaderboard after the Daily Spin (Damian, 2027-01-01): a game room's players by the points they
// collected in every way there is - missions, spin, promos, referrals, games, comments, cashback - today,
// this week or ever. It counts what was earned, as getPointsSummary does; claiming points takes none away.
const { createHash } = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth } = require('./auth');
const { leftSql, requestRoomId } = require('./gameRooms');
const { loadConfig } = require('./gameCredit');
const { addDays, easternDateString, easternIso } = require('./easternTime');
const { openProfileImage } = require('./services/profileImageStorage');

const PERIODS = ['today', 'week', 'all'];
const TOP = 10;
const KEEP_MS = 20 * 1000; // many players spin at the same hour

// Pure: the first day of a period (a week is Monday to Sunday, US Eastern), or null for all time.
function firstDay(period, now = new Date()) {
  const today = easternDateString(now);
  if (period === 'today') return today;
  if (period === 'week') return addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  return null;
}

// Pure: most points first; of two with the same, the one who had them first.
function rank(players) {
  return players.filter((player) => player.points > 0)
    .sort((a, b) => b.points - a.points || String(a.last).localeCompare(String(b.last)) || a.id.localeCompare(b.id))
    .map((player, index) => ({ ...player, rank: index + 1 }));
}

const idOf = (phone, roomId) => createHash('sha256').update(`${process.env.JWT_SECRET || ''}:board:${roomId}:${phone}`).digest('hex').slice(0, 16);
// Other players never see a full name: the nickname, or the first name.
const shownName = (row) => row.lounge_nickname || String(row.name || '').trim().split(/\s+/)[0].slice(0, 20) || 'Player';

// `range`, for the monthly leaderboard: from a day until (not with) another, without cashback and without that leaderboard's own gifts.
async function readPlayers(roomId, period, conn = db, range = null) {
  const day = range ? range.from : firstDay(period);
  const { pointsPerDollar } = await loadConfig(conn, roomId);
  // created_at is the database's own clock, the referrals are in UTC and the deposits in US Eastern.
  const utcOf = (date) => easternIso(`${date} 00:00:00`).slice(0, 19).replace('T', ' ');
  const utc = day ? utcOf(day) : '1000-01-02 00:00:00';
  const since = day ? 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)' : '?';
  const sources = [];
  const params = [];
  const add = (table, { phone = 'phone', points = 'points', at = 'created_at', clock = 'left_at', from = since, value = utc, only = '' } = {}) => {
    sources.push(`SELECT ${phone} AS phone, SUM(${points}) AS points, MAX(${at}) AS last FROM ${table}
      WHERE game_room_id = ? AND ${at} >= ${from} AND ${at} > ${leftSql(clock, `${table}.${phone}`, `${table}.game_room_id`)}${range ? ` AND ${at} < ${from}` : ''}${only} GROUP BY ${phone}`);
    params.push(roomId, value, ...(range ? [utcOf(range.until)] : []));
  };
  for (const table of ['customer_points_ledger', 'deposit_points', 'daily_spins', 'mini_game_runs']) add(table);
  for (const table of ['promo_awards', 'feed_comment_awards']) add(table, { only: " AND status = 'given'" });
  add('manual_points', { only: ` AND status = 'given'${range ? " AND request_key NOT LIKE 'monthly:%'" : ''}` });
  for (const who of ['inviter', 'friend']) {
    add('referrals', { phone: `${who}_phone`, points: `${who}_points`, at: 'COALESCE(rewarded_at_utc, joined_at_utc)', clock: 'left_at_utc', from: '?', only: " AND status = 'rewarded'" });
  }
  // Cashback is kept in dollars. What staff paid out before it became points is not points, in no period.
  if (!range) sources.push(`SELECT phone, FLOOR(LEAST(c.fresh, GREATEST(0, c.amount - COALESCE((SELECT SUM(amount) FROM cashback_payments WHERE cashback_payments.phone = c.phone
      AND cashback_payments.game_room_id = ? AND paid_at_utc > ${leftSql('left_at_utc', 'cashback_payments.phone', 'cashback_payments.game_room_id')} AND undone_at_utc IS NULL), 0))) * ?) AS points, last
    FROM (SELECT phone, SUM(amount) AS amount, SUM(IF(deposited_at >= ?, amount, 0)) AS fresh, MAX(deposited_at) AS last FROM cashback_deposits
      WHERE game_room_id = ? AND deposited_at > ${leftSql('left_at_eastern', 'cashback_deposits.phone', 'cashback_deposits.game_room_id')} GROUP BY phone) c`);
  if (!range) params.push(roomId, pointsPerDollar, `${day || '1000-01-02'} 00:00:00`, roomId);
  const [rows] = await conn.query(
    `SELECT total.phone, total.points, total.last, a.name, a.lounge_nickname, c.profile_image_key
     FROM (SELECT phone, SUM(points) AS points, MAX(last) AS last FROM (${sources.join('\nUNION ALL ')}) every_way GROUP BY phone) total
     JOIN applications a ON a.phone = total.phone AND a.game_room_id = ? AND a.status = 'approved' AND a.left_at IS NULL
     LEFT JOIN customers c ON c.phone = total.phone
     WHERE total.points > 0`,
    [...params, roomId],
  );
  return rank(rows.map((row) => ({
    id: idOf(row.phone, roomId), name: shownName(row), ...(range ? { phone: row.phone, fullName: String(row.name || '').trim() } : {}), points: Number(row.points), last: row.last instanceof Date ? row.last.toISOString() : String(row.last), imageKey: row.profile_image_key || null,
  })));
}

const kept = new Map();
function board(roomId, period) {
  const key = `${roomId}:${firstDay(period) || 'all'}:${period}`;
  const have = kept.get(key);
  if (have && Date.now() - have.at < KEEP_MS) return have.players;
  const players = readPlayers(roomId, period);
  kept.set(key, { at: Date.now(), players });
  players.catch(() => { if (kept.get(key)?.players === players) kept.delete(key); });
  for (const [old, value] of kept) if (Date.now() - value.at > 10 * 60 * 1000) kept.delete(old);
  return players;
}
// A player just won points and looks at the board right after.
function forgetBoard(roomId) {
  for (const key of kept.keys()) if (key.startsWith(`${roomId}:`)) kept.delete(key);
}

const router = express.Router();
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
async function isMember(phone, roomId) {
  const [[row]] = await db.query("SELECT 1 AS member FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved' AND left_at IS NULL", [phone, roomId]);
  return Boolean(row);
}

router.get('/', requireCustomerAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const period = PERIODS.includes(req.query.period) ? req.query.period : 'week';
  try {
    const roomId = requestRoomId(req);
    if (!(await isMember(req.customerPhone, roomId))) return refuse(res, 403, 'NOT_APPROVED', 'You can see the leaderboard once your account is approved.');
    const players = await board(roomId, period);
    const mine = idOf(req.customerPhone, roomId);
    const show = ({ id, rank: place, name, points, imageKey }) => ({
      id, rank: place, name, points, own: id === mine, photo: imageKey ? createHash('sha256').update(imageKey).digest('hex').slice(0, 12) : null,
    });
    const me = players.find((player) => player.id === mine);
    return res.json({ success: true, period, players: players.slice(0, TOP).map(show), me: me ? show(me) : null, total: players.length });
  } catch (error) {
    console.error('load leaderboard failed:', error);
    return refuse(res, 500, 'SERVER_ERROR', 'Unable to load the leaderboard.');
  }
});

// The profile picture of somebody on the board, asked for by the board's own ID, never by phone number.
router.get('/photo/:period/:id', requireCustomerAuth, async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    if (!PERIODS.includes(req.params.period) || !(await isMember(req.customerPhone, roomId))) return res.status(404).end();
    const players = await board(roomId, req.params.period);
    const mine = idOf(req.customerPhone, roomId);
    const player = players.find(({ id, rank: place }) => id === req.params.id && (place <= TOP || id === mine));
    const picture = player?.imageKey && await openProfileImage(player.imageKey);
    if (!picture) return res.status(404).end();
    res.set({ 'Content-Type': picture.contentType, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return picture.filePath ? res.sendFile(picture.filePath) : res.send(Buffer.from(picture.body));
  } catch (error) {
    console.error('load leaderboard picture failed:', error);
    return res.status(500).end();
  }
});

module.exports = { router, firstDay, rank, readPlayers, forgetBoard, shownName };

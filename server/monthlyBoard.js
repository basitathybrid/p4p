// The monthly P4P Leaderboard (Damian's picture, 2027-01-01: "Once a month Leaderboards pop up at beginning
// when you open the app and all 6 players get gifted points"). From the 1st of a month, 5 AM US Eastern (so
// the last deposits are in), everybody sees the month before once: the three players who sent the most
// (Contributors) and the three who collected the most points (Free Points; cashback is their own money back,
// so it does not count, nor do the gifts of the month before). Names are shown in full: the owner allowed it here.
//
// How many points each of the six gets is set by the grandmaster, on his own page. Nothing happens for a
// month that had begun and ended before he set them. The gift is a row in manual_points, so every balance counts it. It is his own
// amount, so Bronze's $25 limit does not cut it; but it waits until the player's free rewards are unlocked ($25 and the ID check).
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { isFeatureOn, requirePlatformOwner } = require('./roomFeatures');
const { DEFAULT_GAME_ROOM_ID, leftSql, requestRoomId } = require('./gameRooms');
const { loadConfig } = require('./gameCredit');
const { bonusStatus } = require('./bonusRules');
const { createNotification } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { COUNTED_DEPOSIT_SQL } = require('./tierPeriod');
const { forgetBoard, readPlayers } = require('./leaderboard');
const { MAX_DOLLARS } = require('./manualPoints');
const { easternDateString, easternIso, toEasternWallTime } = require('./easternTime');

const LISTS = ['contributors', 'free_points'];
const TITLES = { contributors: 'Contributors', free_points: 'Free Points' };
const PLACES = ['1st', '2nd', '3rd'];
const START_HOUR = 5;
const JOB_MINUTES = 5;

// Pure: 'YYYY-MM' moved by some months.
function addMonths(month, by) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}
const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });

// Pure: the month that is celebrated at a moment, or null in the first hours of the 1st.
function celebrated(now = new Date()) {
  const wall = toEasternWallTime(now.toISOString());
  if (wall.slice(8, 10) === '01' && Number(wall.slice(11, 13)) < START_HOUR) return null;
  return addMonths(wall.slice(0, 7), -1);
}

// Pure: the six amounts from the page, or what is wrong with them.
function readAmounts(body, pointsPerDollar) {
  const most = MAX_DOLLARS * pointsPerDollar;
  const amounts = {};
  for (const list of LISTS) {
    const given = body?.[list];
    if (!Array.isArray(given) || given.length !== 3 || given.some((points) => !Number.isSafeInteger(points) || points < 0)) return { error: 'Enter the points for all six places, whole numbers.' };
    if (given.some((points) => points > most)) return { error: `One place can get up to ${most.toLocaleString('en-US')} points.` };
    amounts[list] = given;
  }
  return { amounts };
}

async function readSettings(conn, roomId) {
  const [[row]] = await conn.query('SELECT contributors, free_points, first_month, updated_by FROM monthly_board_settings WHERE game_room_id = ?', [roomId]);
  if (!row) return null;
  const list = (value) => (typeof value === 'string' ? JSON.parse(value) : value).map(Number);
  return { contributors: list(row.contributors), free_points: list(row.free_points), firstMonth: row.first_month, updatedBy: row.updated_by };
}

// The best three of both lists and the numbers of the free games, for one month.
async function standingOf(roomId, month, conn = db) {
  const range = { from: `${month}-01`, until: `${addMonths(month, 1)}-01` };
  const utc = (day) => easternIso(`${day} 00:00:00`).slice(0, 19).replace('T', ' ');
  const local = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';
  const [senders] = await conn.query(
    `SELECT t.phone, a.name, SUM(COALESCE(t.amount_before_fees, t.transaction_amount)) AS value, MAX(t.transaction_datetime) AS last
     FROM transactions t JOIN applications a ON a.phone = t.phone AND a.game_room_id = t.game_room_id AND a.status = 'approved' AND a.left_at IS NULL
     WHERE t.game_room_id = ? AND ${COUNTED_DEPOSIT_SQL} AND t.transaction_datetime >= ? AND t.transaction_datetime < ?
       AND t.transaction_datetime > ${leftSql('left_at_eastern', 't.phone', 't.game_room_id')}
     GROUP BY t.phone, a.name HAVING value > 0 ORDER BY value DESC, last, t.phone LIMIT 3`, [roomId, `${range.from} 00:00:00`, `${range.until} 00:00:00`]);
  const collectors = (await readPlayers(roomId, null, conn, range)).slice(0, 3);
  const [[games]] = await conn.query(
    `SELECT COALESCE(SUM(earned_points), 0) AS won, COUNT(DISTINCT IF(earned_points > 0, phone, NULL)) AS players, COALESCE(SUM(points), 0) AS claimed
     FROM mini_game_runs WHERE game_room_id = ? AND created_at >= ${local} AND created_at < ${local}`, [roomId, utc(range.from), utc(range.until)]);
  return {
    contributors: senders.map((row) => ({ phone: row.phone, name: row.name, value: Number(row.value) })),
    free_points: collectors.map((row) => ({ phone: row.phone, name: row.fullName, value: row.points })),
    games: { won: Number(games.won), players: Number(games.players), claimed: Number(games.claimed) },
  };
}

const withConn = async (work) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
};

// Writes down the six winners of a month, once: what happens later changes nothing any more.
const closeMonth = (roomId, month) => withConn(async (conn) => {
  const settings = await readSettings(conn, roomId);
  if (!settings || month < settings.firstMonth) return false;
  const [board] = await conn.query('INSERT IGNORE INTO monthly_boards (game_room_id, month) VALUES (?, ?)', [roomId, month]);
  if (!board.affectedRows) return false;
  const standing = await standingOf(roomId, month, conn);
  const { won, players, claimed } = standing.games;
  await conn.query('UPDATE monthly_boards SET won = ?, players = ?, claimed = ? WHERE game_room_id = ? AND month = ?', [won, players, claimed, roomId, month]);
  for (const list of LISTS) {
    for (const [index, winner] of standing[list].entries()) {
      const points = settings[list][index];
      await conn.query(`INSERT INTO monthly_board_winners (game_room_id, month, list, place, phone, name, value, points, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [roomId, month, list, index + 1, winner.phone, String(winner.name || 'Player').slice(0, 255), winner.value, points, points > 0 ? 'held' : 'none']);
    }
  }
  return true;
});

// One winner's gift, as soon as their free rewards are unlocked. The key makes a second one impossible.
const giveGift = (id) => withConn(async (conn) => {
  const [[gift]] = await conn.query('SELECT * FROM monthly_board_winners WHERE id = ?', [id]);
  if (!gift) return false;
  const [[member]] = await conn.query("SELECT 1 AS here FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved' AND left_at IS NULL FOR UPDATE", [gift.phone, gift.game_room_id]);
  if (!member || !(await bonusStatus(conn, gift.phone, gift.game_room_id)).unlocked) return false;
  const [mine] = await conn.query("UPDATE monthly_board_winners SET status = 'given', given_at = NOW() WHERE id = ? AND status = 'held'", [id]);
  if (!mine.affectedRows) return false;
  const points = Number(gift.points);
  const note = `${PLACES[gift.place - 1]} place, ${TITLES[gift.list]}, ${monthName(gift.month)}`;
  await conn.query('INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (?, ?, ?, ?, ?, ?)',
    [gift.game_room_id, gift.phone, points, note, 'Monthly leaderboard', `monthly:${gift.game_room_id}:${gift.month}:${gift.list}:${gift.place}`]);
  await createNotification({
    connection: conn, gameRoomId: gift.game_room_id, recipientRole: 'customer', recipientId: gift.phone, type: 'success', eventKey: `monthly-board:${gift.id}`,
    title: `You got ${points.toLocaleString('en-US')} ${points === 1 ? 'point' : 'points'} 🎉`, message: `${note} leaderboard. Congratulations!`,
    actionUrl: '/customer/game-credit', metadata: { kind: 'points', actionLabel: 'See my points' },
  });
  return true;
});

async function runMonthlyBoard(now = new Date(), roomId = DEFAULT_GAME_ROOM_ID) {
  const month = celebrated(now);
  if (!month || !(await isFeatureOn(roomId, 'monthly_board'))) return 0;
  await closeMonth(roomId, month);
  const [waiting] = await db.query("SELECT id FROM monthly_board_winners WHERE game_room_id = ? AND month = ? AND status = 'held'", [roomId, month]);
  let given = 0;
  for (const { id } of waiting) {
    // One player's problem must not hold up the others.
    try { if (await giveGift(id)) given += 1; } catch (error) { console.error(`monthly gift ${id} failed:`, error); }
  }
  if (given) forgetBoard(roomId);
  return given;
}

function startMonthlyBoard() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await runMonthlyBoard(); } catch (error) { console.error('monthly leaderboard failed:', error); } finally { running = false; }
  };
  setTimeout(run, 30000).unref();
  setInterval(run, JOB_MINUTES * 60 * 1000).unref();
}

// ---------- The player ----------

// The board a player has not seen yet, or null. What the contributors sent is never told.
async function monthlyBoardFor(phone, roomId, now = new Date()) {
  const month = celebrated(now);
  if (!month || !(await isFeatureOn(roomId, 'monthly_board'))) return null;
  const [[board]] = await db.query(`SELECT won, players, claimed FROM monthly_boards b WHERE game_room_id = ? AND month = ?
    AND NOT EXISTS (SELECT 1 FROM monthly_board_seen s WHERE s.game_room_id = b.game_room_id AND s.month = b.month AND s.phone = ?)`, [roomId, month, phone]);
  if (!board) return null;
  const [winners] = await db.query('SELECT list, place, phone, name, value, points, status FROM monthly_board_winners WHERE game_room_id = ? AND month = ? ORDER BY place', [roomId, month]);
  if (!winners.length) return null;
  const listOf = (list) => winners.filter((row) => row.list === list).map((row) => ({
    place: Number(row.place), name: row.name, gift: Number(row.points), own: row.phone === phone, ...(list === 'free_points' ? { points: Number(row.value) } : {}),
  }));
  const own = winners.filter((row) => row.phone === phone && Number(row.points) > 0);
  const sumOf = (status) => own.filter((row) => row.status === status).reduce((sum, row) => sum + Number(row.points), 0);
  return {
    month, contributors: listOf('contributors'), freePoints: listOf('free_points'),
    games: { won: Number(board.won), players: Number(board.players), claimed: Number(board.claimed) }, given: sumOf('given'), held: sumOf('held'),
  };
}

const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const failed = (res, what, error) => { console.error(`${what} failed:`, error); return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.'); };
const customerRouter = express.Router();
customerRouter.post('/seen', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const month = String(req.body?.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return refuse(res, 400, 'VALIDATION_ERROR', 'Unknown month.');
  try {
    await db.query(`INSERT IGNORE INTO monthly_board_seen (game_room_id, month, phone) SELECT game_room_id, month, ? FROM monthly_boards WHERE game_room_id = ? AND month = ?`, [req.customerPhone, requestRoomId(req), month]);
    return res.json({ success: true });
  } catch (error) {
    return failed(res, 'save monthly board seen', error);
  }
});

// ---------- The grandmaster ----------

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

async function manageData(roomId, now = new Date()) {
  const month = easternDateString(now).slice(0, 7);
  const [settings, { pointsPerDollar }, standing, [past]] = await Promise.all([
    readSettings(db, roomId), loadConfig(db, roomId), standingOf(roomId, month),
    db.query('SELECT month, list, place, name, value, points, status FROM monthly_board_winners WHERE game_room_id = ? ORDER BY month DESC, list, place LIMIT 36', [roomId]),
  ]);
  const plain = (rows) => rows.map(({ name, value }) => ({ name, value }));
  return {
    month, settings, pointsPerDollar, most: MAX_DOLLARS * pointsPerDollar, next: `${addMonths(month, 1)}-01`,
    now: { contributors: plain(standing.contributors), free_points: plain(standing.free_points), games: standing.games },
    past: past.map((row) => ({ ...row, place: Number(row.place), value: Number(row.value), points: Number(row.points) })),
  };
}

router.get('/', async (req, res) => {
  try {
    return res.json({ success: true, ...await manageData(requestRoomId(req)) });
  } catch (error) {
    return failed(res, 'load monthly leaderboard', error);
  }
});

router.put('/', express.json({ limit: '2kb' }), async (req, res) => {
  try {
    const roomId = requestRoomId(req);
    const { amounts, error } = readAmounts(req.body, (await loadConfig(db, roomId)).pointsPerDollar);
    if (error) return refuse(res, 400, 'VALIDATION_ERROR', error);
    await withConn(async (conn) => {
      await conn.query(
        `INSERT INTO monthly_board_settings (game_room_id, contributors, free_points, first_month, updated_by) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE contributors = VALUES(contributors), free_points = VALUES(free_points), updated_by = VALUES(updated_by)`,
        [roomId, JSON.stringify(amounts.contributors), JSON.stringify(amounts.free_points), easternDateString().slice(0, 7), String(req.user.name || req.user.username || 'Grandmaster').slice(0, 255)]);
      await writeAuditLog(req.user, 'monthly_leaderboard_updated', 'settings', 'monthly_board', { points: LISTS.flatMap((list) => amounts[list]).reduce((sum, points) => sum + points, 0) }, conn);
    });
    return res.json({ success: true, ...await manageData(roomId) });
  } catch (error) {
    return failed(res, 'save monthly leaderboard', error);
  }
});

module.exports = { router, customerRouter, addMonths, celebrated, monthlyBoardFor, readAmounts, runMonthlyBoard, standingOf, startMonthlyBoard };

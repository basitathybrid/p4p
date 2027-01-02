const express = require('express');
const db = require('./db');
const { shownTierSql } = require('./tierWelcome');
const { requireAuth, requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { leftSql, requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { mayActAsMaster } = require('./homeBanners');
const { readClaimMobileId, sameMobileId } = require('./mobileId');
const { PROFILE_GAME } = require('./accountRequests');
const { bonusStatus, loadRefusal, staffRefusal } = require('./bonusRules');
const { chosenRoom, roomIdsOf, searchDigits, searchWords, staffRooms, staffTitle } = require('./staffRooms');
const { DAY_NAMES, DEFAULT_CLAIM_DAY, claimWindow, isClaimDay } = require('./claimDay');
const requestHours = require('./requestHours');

// The games a player can ask for credit in: the Popular Games.
const GAMES = ['Golden Dragon', 'Magic City', 'Ultrathunder', 'Dragon Fury', '4 King Poker'];

const DEFAULT_RATE = 1000;
const MAX_RATE = 1000000;
const MAX_AMOUNT = 10000;
const MAX_OPTIONS = 20;
const MAX_PENDING_PER_PLAYER = 5;
const REQUEST_STATUSES = ['pending', 'completed', 'cancelled', 'rejected'];

const router = express.Router();
const inRoom = chosenRoom('game_credit');

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

// ---------- Helpers ----------

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function actorName(req) {
  return String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
}

function requestCode(id) {
  return `GC-${String(id).padStart(4, '0')}`;
}

// Plain text only: trims, and turns control characters and runs of whitespace into single spaces.
function cleanText(value, maxLength) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? null : text;
}

// My Points in one game room = points earned there from missions, deposits, promos, daily spins, free games, comment rewards, referrals and cashback, minus points held by
// pending requests and used by completed ones there. Each room's points are separate, and those from
// before the player last deleted the room from their list are gone.
// A grandmaster who puts them in another room moves their points along (roomAssign.js): out here, in there.
// Cashback stays stored in dollars and cents and is turned into points here, at the rate of now:
// what a player earned, less what staff loaded into their game when that was still done by hand.
async function getPointsSummary(phone, gameRoomId, executor = db) {
  if (!gameRoomId) throw new Error('getPointsSummary needs the game room.');
  const [[row]] = await executor.query(
    `SELECT
       (SELECT COALESCE(SUM(points), 0) FROM customer_points_ledger WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'customer_points_ledger.phone', 'customer_points_ledger.game_room_id')})
         + (SELECT COALESCE(SUM(inviter_points), 0) FROM referrals WHERE inviter_phone = ? AND game_room_id = ? AND COALESCE(rewarded_at_utc, joined_at_utc) > ${leftSql('left_at_utc', 'referrals.inviter_phone', 'referrals.game_room_id')} AND status = 'rewarded')
         + (SELECT COALESCE(SUM(friend_points), 0) FROM referrals WHERE friend_phone = ? AND game_room_id = ? AND COALESCE(rewarded_at_utc, joined_at_utc) > ${leftSql('left_at_utc', 'referrals.friend_phone', 'referrals.game_room_id')} AND status = 'rewarded')
         + (SELECT COALESCE(SUM(points), 0) FROM deposit_points WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'deposit_points.phone', 'deposit_points.game_room_id')})
         + (SELECT COALESCE(SUM(points), 0) FROM promo_awards WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'promo_awards.phone', 'promo_awards.game_room_id')} AND status = 'given')
         + (SELECT COALESCE(SUM(points), 0) FROM daily_spins WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'daily_spins.phone', 'daily_spins.game_room_id')})
         + (SELECT COALESCE(SUM(points), 0) FROM mini_game_runs WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'mini_game_runs.phone', 'mini_game_runs.game_room_id')})
         + (SELECT COALESCE(SUM(points), 0) FROM feed_comment_awards WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'feed_comment_awards.phone', 'feed_comment_awards.game_room_id')} AND status = 'given')
         + (SELECT COALESCE(SUM(points), 0) FROM manual_points WHERE phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'manual_points.phone', 'manual_points.game_room_id')} AND status = 'given')
         + (SELECT COALESCE(SUM(points), 0) FROM moved_points WHERE phone = ? AND game_room_id = ? AND points > 0 AND created_at > ${leftSql('left_at', 'moved_points.phone', 'moved_points.game_room_id')})
         + (SELECT FLOOR(GREATEST(0,
              (SELECT COALESCE(SUM(amount), 0) FROM cashback_deposits WHERE phone = ? AND game_room_id = ? AND deposited_at > ${leftSql('left_at_eastern', 'cashback_deposits.phone', 'cashback_deposits.game_room_id')})
              - (SELECT COALESCE(SUM(amount), 0) FROM cashback_payments WHERE phone = ? AND game_room_id = ? AND paid_at_utc > ${leftSql('left_at_utc', 'cashback_payments.phone', 'cashback_payments.game_room_id')} AND undone_at_utc IS NULL)
            ) * COALESCE((SELECT points_per_dollar FROM game_credit_settings WHERE game_room_id = ?), ${DEFAULT_RATE}))) AS earned,
       (SELECT COALESCE(SUM(points), 0) FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'game_credit_requests.customer_phone', 'game_credit_requests.game_room_id')} AND status = 'pending') AS held,
       (SELECT COALESCE(SUM(points), 0) FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? AND created_at > ${leftSql('left_at', 'game_credit_requests.customer_phone', 'game_credit_requests.game_room_id')} AND status = 'completed')
         + (SELECT COALESCE(SUM(-points), 0) FROM moved_points WHERE phone = ? AND game_room_id = ? AND points < 0 AND created_at > ${leftSql('left_at', 'moved_points.phone', 'moved_points.game_room_id')}) AS used`,
    [...Array(12).fill([phone, gameRoomId]).flat(), gameRoomId, ...Array(3).fill([phone, gameRoomId]).flat()],
  );
  const earned = Number(row.earned) || 0;
  const held = Number(row.held) || 0;
  const used = Number(row.used) || 0;
  return { earned, held, used, available: Math.max(0, earned - held - used) };
}

// $1 now equals another number of points: every stored number of points in the room is converted,
// so what players have keeps its value in dollars. Earned points round up, in their favor.
// Cashback needs nothing: it is stored in dollars.
// What missions and promos give from now on is set by the supervisors.
async function convertPoints(conn, gameRoomId, from, to) {
  await conn.query('UPDATE customer_points_ledger SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query(
    'UPDATE referrals SET inviter_points = CEIL(inviter_points * ? / ?), friend_points = CEIL(friend_points * ? / ?) WHERE game_room_id = ?',
    [to, from, to, from, gameRoomId],
  );
  await conn.query('UPDATE deposit_points SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE promo_awards SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE daily_spins SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE mini_game_runs SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE manual_points SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE moved_points SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE monthly_board_winners SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  await conn.query('UPDATE feed_comment_awards SET points = CEIL(points * ? / ?) WHERE game_room_id = ?', [to, from, gameRoomId]);
  // A comment reward is promised in dollars, so the ones still running follow the new rate too.
  await conn.query('UPDATE feed_comment_rewards SET points = amount_dollars * ? WHERE game_room_id = ?', [to, gameRoomId]);
  await conn.query(
    `UPDATE game_credit_requests SET points = ROUND(points * ? / ?), points_per_dollar = GREATEST(1, ROUND(points_per_dollar * ? / ?))
     WHERE game_room_id = ?`,
    [to, from, to, from, gameRoomId],
  );
}

// One game room's rate and credit amounts.
async function loadConfig(executor, gameRoomId) {
  const [[settings]] = await executor.query(
    'SELECT points_per_dollar, claim_day, updated_at, updated_by FROM game_credit_settings WHERE game_room_id = ?',
    [gameRoomId],
  );
  const [options] = await executor.query(
    'SELECT amount_dollars, is_active FROM game_credit_options WHERE game_room_id = ? ORDER BY amount_dollars ASC',
    [gameRoomId],
  );
  const pointsPerDollar = Number(settings?.points_per_dollar) || DEFAULT_RATE;
  return {
    pointsPerDollar,
    claimDay: !settings ? DEFAULT_CLAIM_DAY : settings.claim_day === null ? null : Number(settings.claim_day),
    updatedAt: settings?.updated_at || null,
    updatedBy: settings?.updated_by || null,
    options: options.map((option) => ({
      amount: Number(option.amount_dollars),
      points: Number(option.amount_dollars) * pointsPerDollar,
      active: Boolean(option.is_active),
    })),
  };
}

function formatRequest(row, { withPlayer = false } = {}) {
  const request = {
    id: Number(row.id),
    code: requestCode(row.id),
    amount: Number(row.amount_dollars),
    points: Number(row.points),
    game: row.game_name,
    gameUsername: row.game_username,
    note: row.note || '',
    status: row.status,
    rejectReason: row.reject_reason || '',
    createdAt: row.created_at,
    processedAt: row.processed_at,
    processedBy: row.processed_by,
  };
  if (withPlayer) {
    request.player = {
      name: row.player_name,
      phone: row.customer_phone,
      tier: row.tier || 'Bronze',
    };
    request.room = { id: Number(row.game_room_id), name: row.room_name };
    request.waitingSeconds = row.status === 'pending' ? Math.max(0, Number(row.waiting_seconds) || 0) : null;
    // Staff see at once when the player typed another Mobile ID than their own.
    request.profileMobileId = row.game_name === PROFILE_GAME && row.player_mobile_id && !sameMobileId(row.player_mobile_id, row.game_username)
      ? row.player_mobile_id : null;
  }
  return request;
}

// The player's Mobile ID in each game, filled in on the claim form: the login staff sent them,
// else their own Mobile ID (Golden Dragon) or the one of their last completed request.
async function knownMobileIds(phone, gameRoomId) {
  const owner = [phone, gameRoomId];
  const [[[account]], [logins], [done]] = await Promise.all([
    db.query('SELECT player_mobile_id FROM applications WHERE phone = ? AND game_room_id = ?', owner),
    db.query(
      "SELECT game_name, login_id FROM game_account_requests WHERE customer_phone = ? AND game_room_id = ? AND status = 'completed' AND login_id IS NOT NULL ORDER BY login_sent_at, id",
      owner,
    ),
    db.query("SELECT game_name, game_username FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? AND status = 'completed' ORDER BY id", owner),
  ]);
  return {
    ...Object.fromEntries(done.map((row) => [row.game_name, row.game_username])),
    ...(account?.player_mobile_id ? { [PROFILE_GAME]: account.player_mobile_id } : {}),
    ...Object.fromEntries(logins.map((row) => [row.game_name, row.login_id])),
  };
}

// ---------- Player ----------

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const [config, points, [rows], mobileIds, hours] = await Promise.all([
      loadConfig(db, requestRoomId(req)),
      getPointsSummary(req.customerPhone, requestRoomId(req)),
      db.query(
        'SELECT * FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? ORDER BY id DESC LIMIT 100',
        [req.customerPhone, requestRoomId(req)],
      ),
      knownMobileIds(req.customerPhone, requestRoomId(req)),
      requestHours.ofRoom(requestRoomId(req)),
    ]);
    return res.json({
      success: true,
      pointsPerDollar: config.pointsPerDollar,
      options: config.options.filter((option) => option.active).map(({ amount, points: cost }) => ({ amount, points: cost })),
      points,
      claim: claimWindow(config.claimDay),
      hours,
      games: GAMES,
      mobileIds,
      requests: rows.map((row) => formatRequest(row)),
    });
  } catch (error) {
    console.error('load game credit for player failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load game credit.' });
  }
});

router.post('/me/requests', requireCustomerAuth, requestHours.open, express.json({ limit: '4kb' }), async (req, res) => {
  const phone = req.customerPhone;
  const amount = Number(req.body?.amount);
  const game = GAMES.find((name) => name === req.body?.game);
  const note = cleanText(req.body?.note, 500);

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a game credit amount.' });
  }
  if (!game) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose your game.' });
  if (note === null) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Notes can be up to 500 characters.' });

  // Never without a Mobile ID: staff need it to load the credit.
  let gameUsername;
  try {
    const [[room]] = await db.query('SELECT room_code FROM game_rooms WHERE id = ?', [requestRoomId(req)]);
    const read = readClaimMobileId(req.body?.gameUsername, { roomCode: room?.room_code, phone });
    if (read.problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: read.problem });
    gameUsername = read.mobileId;
  } catch (error) {
    console.error('check claim Mobile ID failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your request.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Locking the player's account row makes two quick requests take turns, so points can't be spent twice.
    const [[account]] = await conn.query(
      'SELECT name, status FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE',
      [phone, requestRoomId(req)],
    );
    if (!account) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Account not found.' });
    }
    if (account.status !== 'approved') {
      await conn.rollback();
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Your account must be approved first.' });
    }

    const locked = loadRefusal(await bonusStatus(conn, phone, requestRoomId(req)));
    if (locked) {
      await conn.rollback();
      return res.status(403).json({ success: false, ...locked });
    }

    const config = await loadConfig(conn, requestRoomId(req));
    if (!claimWindow(config.claimDay).open) {
      await conn.rollback();
      const [opens, closes] = [config.claimDay, (config.claimDay + 1) % 7].map((day) => DAY_NAMES[day]);
      return res.status(409).json({
        success: false,
        code: 'CLAIMS_CLOSED',
        message: `You can claim every ${opens}, from 5 AM until ${closes} 5 AM Eastern time. Your points stay safe until then.`,
      });
    }
    const option = config.options.find((item) => item.active && item.amount === amount);
    if (!option) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'OPTION_UNAVAILABLE', message: 'This amount is no longer available. Please choose another one.' });
    }

    const [[{ pending }]] = await conn.query(
      "SELECT COUNT(*) AS pending FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? AND status = 'pending'",
      [phone, requestRoomId(req)],
    );
    if (Number(pending) >= MAX_PENDING_PER_PLAYER) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'TOO_MANY_PENDING', message: `You can have up to ${MAX_PENDING_PER_PLAYER} requests waiting at once.` });
    }

    const points = await getPointsSummary(phone, requestRoomId(req), conn);
    if (points.available < option.points) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        code: 'NOT_ENOUGH_POINTS',
        message: `You need ${(option.points - points.available).toLocaleString('en-US')} more points for $${amount} game credit.`,
      });
    }

    const [result] = await conn.query(
      `INSERT INTO game_credit_requests
         (customer_phone, amount_dollars, points, points_per_dollar, game_name, game_username, note, game_room_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [phone, amount, option.points, config.pointsPerDollar, game, gameUsername, note || null, requestRoomId(req)],
    );
    const id = result.insertId;
    await writeAuditLog(req.user, 'game_credit_requested', 'customer', phone, { request: requestCode(id), amount, points: option.points, game }, conn);
    await notifySupervisors({
      connection: conn,
      gameRoomId: requestRoomId(req),
      title: 'New game credit request',
      message: `${account.name || 'A player'} asked for $${amount} game credit in ${game}. Mobile ID: ${gameUsername}`,
      eventKey: `game-credit:new:${id}`,
      actionUrl: `/supervisor/game-credit?tab=requests&room=${requestRoomId(req)}`,
      assigned: true,
      metadata: { kind: 'game_credit', requestId: id, actionLabel: 'Open game credit requests' },
    });
    await conn.commit();

    const [[row]] = await db.query('SELECT * FROM game_credit_requests WHERE id = ?', [id]);
    return res.status(201).json({ success: true, request: formatRequest(row), points: await getPointsSummary(phone, requestRoomId(req)) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('create game credit request failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your request.' });
  } finally {
    conn.release();
  }
});

router.post('/me/requests/:id/cancel', requireCustomerAuth, async (req, res) => {
  try {
    const id = positiveId(req.params.id);
    if (!id) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid request.' });
    const [result] = await db.query(
      "UPDATE game_credit_requests SET status = 'cancelled', processed_at = NOW() WHERE id = ? AND customer_phone = ? AND game_room_id = ? AND status = 'pending'",
      [id, req.customerPhone, requestRoomId(req)],
    );
    if (!result.affectedRows) {
      return res.status(409).json({ success: false, code: 'NOT_PENDING', message: 'This request is no longer waiting, so it can’t be cancelled.' });
    }
    await writeAuditLog(req.user, 'game_credit_cancelled', 'customer', req.customerPhone, { request: requestCode(id) });
    return res.json({ success: true, points: await getPointsSummary(req.customerPhone, requestRoomId(req)) });
  } catch (error) {
    console.error('cancel game credit request failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to cancel this request.' });
  }
});

// ---------- Supervisor: requests ----------

// A request as the staff see it.
const STAFF_REQUEST_SQL = `SELECT r.*, TIMESTAMPDIFF(SECOND, r.created_at, NOW()) AS waiting_seconds, room.name AS room_name, a.name AS player_name, a.player_mobile_id, ${shownTierSql('u')} AS tier
  FROM game_credit_requests r
  JOIN game_rooms room ON room.id = r.game_room_id
  JOIN applications a ON a.phone = r.customer_phone AND a.game_room_id = r.game_room_id
  LEFT JOIN customer_usage u ON u.phone = r.customer_phone AND u.game_room_id = r.game_room_id`;

// The game rooms this person may open here, with how many requests wait in each.
router.get('/requests/rooms', requireSupervisorAuth, async (req, res) => {
  try {
    const [rooms, title] = await Promise.all([staffRooms(req, 'game_credit'), staffTitle(req)]);
    const [rows] = await db.query("SELECT game_room_id, COUNT(*) AS total FROM game_credit_requests WHERE game_room_id IN (?) AND status = 'pending' GROUP BY game_room_id", [rooms.map((room) => room.id)]);
    const pending = new Map(rows.map((row) => [Number(row.game_room_id), Number(row.total)]));
    return res.json({ success: true, title, ownRoomId: requestRoomId(req), rooms: rooms.map((room) => ({ ...room, count: pending.get(room.id) || 0 })) });
  } catch (error) {
    console.error('load game credit rooms failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your game rooms.' });
  }
});

router.get('/summary', requireSupervisorAuth, inRoom, async (req, res) => {
  try {
    const [[row]] = await db.query(
      "SELECT COUNT(*) AS pending FROM game_credit_requests WHERE game_room_id IN (?) AND status = 'pending'",
      [roomIdsOf(req)],
    );
    return res.json({ success: true, pending: Number(row.pending) });
  } catch (error) {
    console.error('load game credit summary failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load game credit summary.' });
  }
});

router.get('/requests', requireSupervisorAuth, inRoom, async (req, res) => {
  try {
    const filter = ['pending', 'completed', 'closed', 'all'].includes(req.query.status) ? req.query.status : 'pending';
    const where = {
      pending: "r.status = 'pending'",
      completed: "r.status = 'completed'",
      closed: "r.status IN ('cancelled', 'rejected')",
      all: '1 = 1',
    }[filter];
    const rooms = roomIdsOf(req);
    // A player's name, their Mobile ID (in the request or in Player Details), phone, game or request number.
    const digits = searchDigits(req.query.q);
    const words = searchWords(req.query.q);
    const found = words.map(() => " AND CONCAT_WS(' ', a.name, r.game_username, a.player_mobile_id, r.customer_phone, r.game_name, CONCAT('GC-', LPAD(r.id, 4, '0'))) LIKE ?").join('');
    const search = !words.length ? '' : ` AND ((1 = 1${found})${digits ? ' OR r.customer_phone LIKE ?' : ''})`;
    const [rows] = await db.query(
      `${STAFF_REQUEST_SQL}
       WHERE r.game_room_id IN (?) AND ${where}${search}
       ORDER BY ${filter === 'pending' ? 'r.id ASC' : filter === 'completed' ? 'r.processed_at DESC, r.id DESC' : 'r.id DESC'}
       LIMIT 300`,
      [rooms, ...words, ...(words.length && digits ? [digits] : [])],
    );
    const [countRows] = await db.query(
      'SELECT status, COUNT(*) AS total FROM game_credit_requests WHERE game_room_id IN (?) GROUP BY status',
      [rooms],
    );
    const counts = Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0]));
    countRows.forEach((row) => { counts[row.status] = Number(row.total); });
    return res.json({
      success: true,
      requests: rows.map((row) => formatRequest(row, { withPlayer: true })),
      counts: {
        all: REQUEST_STATUSES.reduce((sum, status) => sum + counts[status], 0),
        pending: counts.pending,
        completed: counts.completed,
        closed: counts.cancelled + counts.rejected,
      },
    });
  } catch (error) {
    console.error('load game credit requests failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load game credit requests.' });
  }
});

async function finishRequest(req, res, { status, reason = null }) {
  const id = positiveId(req.params.id);
  if (!id) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid request.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Another room's request answers as not found.
    const [[row]] = await conn.query(
      'SELECT * FROM game_credit_requests WHERE id = ? AND game_room_id = ? FOR UPDATE',
      [id, requestRoomId(req)],
    );
    if (!row) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Request not found.' });
    }
    if (row.status !== 'pending') {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'NOT_PENDING', message: `This request was already ${row.status}.` });
    }
    if (status === 'completed') {
      const [[player]] = await conn.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ?', [row.customer_phone, row.game_room_id]);
      const bonus = await bonusStatus(conn, row.customer_phone, row.game_room_id);
      const locked = loadRefusal(bonus) && staffRefusal(bonus, player?.name || 'This player');
      if (locked) {
        await conn.rollback();
        return res.status(409).json({ success: false, ...locked });
      }
    }
    await conn.query(
      'UPDATE game_credit_requests SET status = ?, reject_reason = ?, processed_at = NOW(), processed_by = ? WHERE id = ?',
      [status, reason, actorName(req), id],
    );
    const code = requestCode(id);
    const amount = Number(row.amount_dollars);
    await writeAuditLog(
      req.user,
      status === 'completed' ? 'game_credit_completed' : 'game_credit_rejected',
      'customer',
      row.customer_phone,
      { request: code, amount, points: Number(row.points), game: row.game_name, ...(reason ? { reason } : {}) },
      conn,
    );
    await createNotification({
      connection: conn,
      gameRoomId: row.game_room_id,
      recipientRole: 'customer',
      recipientId: row.customer_phone,
      title: status === 'completed' ? 'Game credit added 🎮' : 'Game credit request rejected',
      message: status === 'completed'
        ? `$${amount} game credit was added to your ${row.game_name} account (${code}).`
        : `Your $${amount} request (${code}) was rejected: ${reason} Your ${Number(row.points).toLocaleString('en-US')} points were returned.`,
      type: status === 'completed' ? 'success' : 'warning',
      eventKey: `game-credit:${id}:${status}`,
      actionUrl: '/customer/game-credit',
    });
    await conn.commit();

    const [[updated]] = await db.query(
      `${STAFF_REQUEST_SQL} WHERE r.id = ?`,
      [id],
    );
    return res.json({ success: true, request: formatRequest(updated, { withPlayer: true }) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error(`${status} game credit request failed:`, error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update this request.' });
  } finally {
    conn.release();
  }
}

router.post('/requests/:id/complete', requireSupervisorAuth, inRoom, (req, res) => finishRequest(req, res, { status: 'completed' }));

router.post('/requests/:id/reject', requireSupervisorAuth, inRoom, express.json({ limit: '2kb' }), (req, res) => {
  const reason = cleanText(req.body?.reason, 255);
  if (!reason || reason.length < 3) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Write a short reason for the player (up to 255 characters).' });
  }
  return finishRequest(req, res, { status: 'rejected', reason: /[.!?]$/.test(reason) ? reason : `${reason}.` });
});

// ---------- Configuration ----------

// Supervisors and PayFe basic users can see the settings; only supervisors can change them.
router.get('/config', requireAuth(), inRoom, async (req, res) => {
  if (!['supervisor', 'basic'].includes(req.user.role)) {
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied.' });
  }
  try {
    return res.json({ success: true, config: await loadConfig(db, requestRoomId(req)), canEdit: await mayActAsMaster(req) });
  } catch (error) {
    console.error('load game credit config failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load game credit settings.' });
  }
});

router.put('/config', requireSupervisorAuth, inRoom, requireMaster, express.json({ limit: '8kb' }), async (req, res) => {
  const pointsPerDollar = Number(req.body?.pointsPerDollar);
  const options = Array.isArray(req.body?.options) ? req.body.options : null;

  if (!Number.isSafeInteger(pointsPerDollar) || pointsPerDollar < 1 || pointsPerDollar > MAX_RATE) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `$1 must equal a whole number of points from 1 to ${MAX_RATE.toLocaleString('en-US')}.` });
  }
  // A page from before there was a claim day does not send one: then it stays as it is.
  const newClaimDay = req.body?.claimDay;
  if (newClaimDay !== undefined && !isClaimDay(newClaimDay)) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose the day players can claim.' });
  }
  if (!options || options.length === 0 || options.length > MAX_OPTIONS) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Add between 1 and ${MAX_OPTIONS} credit amounts.` });
  }
  const amounts = new Set();
  const cleaned = [];
  for (const option of options) {
    const amount = Number(option?.amount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Each amount must be a whole dollar amount from $1 to $${MAX_AMOUNT.toLocaleString('en-US')}.` });
    }
    if (amounts.has(amount)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `$${amount} is listed twice.` });
    }
    amounts.add(amount);
    cleaned.push({ amount, active: option.active !== false });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    const before = await loadConfig(conn, gameRoomId);
    const claimDay = newClaimDay === undefined ? before.claimDay : newClaimDay;
    await conn.query(
      `INSERT INTO game_credit_settings (game_room_id, points_per_dollar, claim_day, updated_at, updated_by)
       VALUES (?, ?, ?, NOW(), ?)
       ON DUPLICATE KEY UPDATE points_per_dollar = VALUES(points_per_dollar), claim_day = VALUES(claim_day), updated_at = NOW(), updated_by = VALUES(updated_by)`,
      [gameRoomId, pointsPerDollar, claimDay, actorName(req)],
    );
    if (before.pointsPerDollar !== pointsPerDollar) await convertPoints(conn, gameRoomId, before.pointsPerDollar, pointsPerDollar);
    await conn.query('DELETE FROM game_credit_options WHERE game_room_id = ?', [gameRoomId]);
    await conn.query(
      'INSERT INTO game_credit_options (amount_dollars, is_active, game_room_id) VALUES ?',
      [cleaned.map((option) => [option.amount, option.active ? 1 : 0, gameRoomId])],
    );
    const after = await loadConfig(conn, gameRoomId);
    await writeAuditLog(req.user, 'game_credit_config_updated', 'settings', 'game_credit', {
      before: { pointsPerDollar: before.pointsPerDollar, claimDay: before.claimDay, options: before.options.map(({ amount, active }) => ({ amount, active })) },
      after: { pointsPerDollar: after.pointsPerDollar, claimDay: after.claimDay, options: after.options.map(({ amount, active }) => ({ amount, active })) },
    }, conn);
    await conn.commit();
    return res.json({ success: true, config: after, canEdit: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('update game credit config failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save game credit settings.' });
  } finally {
    conn.release();
  }
});

module.exports = { router, getPointsSummary, loadConfig, GAMES };

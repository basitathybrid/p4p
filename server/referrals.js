// Refer a Friend. Each player has a code per game room. A friend who signs up with it is
// linked to the player. When the friend is approved and has deposited enough, and the player who
// invited them is a regular player (enough deposits in the last 30 days), a timed job asks the
// room's supervisors to approve the reward; once one does, the player gets points (worth a set
// dollar amount at the room's Game Credit rate). A room can also reward the friend, or ask the
// friend to verify their ID first (the check on the Birthday Freeplay page).
//
// A referral row carries its own state: waiting -> rewarded, or blocked. A waiting row with
// qualified_at_utc set has met the conditions and needs approval. The points count
// toward a player's balance only while the row is 'rewarded' (see getPointsSummary), so taking
// a reward back is one update.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { loadConfig } = require('./gameCredit');
const { ID_MISSING_SQL, allowed, bonusStatus, money, staffRefusal } = require('./bonusRules');
const { easternDateString, toEasternWallTime } = require('./easternTime');
const { featureOnSql, isFeatureOn } = require('./roomFeatures');
const { isContestRunning } = require('./championshipState');

// No letters or digits that are easy to mix up (0/O, 1/I/L).
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 7;
const JOB_MINUTES = 5;
// After this many days a paid reward is final, even if a deposit is refunded later.
const TAKE_BACK_DAYS = 90;

// A regular player: this many completed deposits (the room's setting) in this many days.
const REGULAR_DAYS = 30;

const DEFAULTS = { enabled: false, requireId: false, minDeposit: 50, inviterReward: 5, friendReward: 0, monthlyLimit: 3, regularDeposits: 3 };
const LIMITS = {
  minDeposit: [1, 10000, 'The minimum deposit'],
  inviterReward: [0, 1000, "The player's reward"],
  friendReward: [0, 1000, "The friend's reward"],
  monthlyLimit: [1, 1000, 'The monthly limit'],
  regularDeposits: [0, 100, 'The deposits that make a regular player'],
};

const utcString = (date) => date.toISOString().slice(0, 19).replace('T', ' ');
const isoFromUtc = (value) => (value ? `${String(value).replace(' ', 'T')}Z` : null);
const firstNameOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'A friend';

function cleanCode(value) {
  const code = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH ? code : '';
}

async function getSettings(executor, gameRoomId) {
  const [[row]] = await executor.query(
    `SELECT enabled, require_id, min_deposit, inviter_reward, friend_reward, monthly_limit, regular_deposits, updated_by, updated_at
     FROM referral_settings WHERE game_room_id = ?`,
    [gameRoomId],
  );
  if (!row) return { ...DEFAULTS, updatedBy: null, updatedAt: null };
  return {
    enabled: Boolean(Number(row.enabled)),
    requireId: Boolean(Number(row.require_id)),
    minDeposit: Number(row.min_deposit),
    inviterReward: Number(row.inviter_reward),
    friendReward: Number(row.friend_reward),
    monthlyLimit: Number(row.monthly_limit),
    regularDeposits: Number(row.regular_deposits),
    updatedBy: row.updated_by || null,
    updatedAt: row.updated_at || null,
  };
}

// Pure: the settings from a form, or what is wrong with them.
function readSettings(body) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether Refer a Friend is on or off.' };
  if (typeof body.requireId !== 'boolean') return { error: 'Choose whether the friend must verify their ID.' };
  const settings = { enabled: body.enabled, requireId: body.requireId };
  for (const [key, [min, max, label]] of Object.entries(LIMITS)) {
    const value = body[key];
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      return { error: `${label} must be a whole number from ${min} to ${max.toLocaleString('en-US')}.` };
    }
    settings[key] = value;
  }
  if (!settings.inviterReward && !settings.friendReward) return { error: 'Give a reward to the player, the friend, or both.' };
  return { settings };
}

// ---------- Codes and sign-up ----------

async function getOrCreateCode(phone, gameRoomId, executor = db) {
  const find = async () => {
    const [[row]] = await executor.query('SELECT code FROM referral_codes WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    return row?.code || null;
  };
  let code = await find();
  for (let attempt = 0; !code && attempt < 5; attempt += 1) {
    const fresh = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
    // Ignored when the code is taken, or another tab just made this player's code.
    await executor.query('INSERT IGNORE INTO referral_codes (code, phone, game_room_id) VALUES (?, ?, ?)', [fresh, phone, gameRoomId]);
    code = await find();
  }
  if (!code) throw new Error('Could not create a referral code.');
  return code;
}

// The working code's owner and room, or null: unknown, the owner is not an approved player
// any more, or the room has Refer a Friend off.
async function findCode(value, executor = db) {
  const code = cleanCode(value);
  if (!code) return null;
  const [[row]] = await executor.query(
    `SELECT c.code, c.phone, c.game_room_id, a.name, room.name AS room_name, room.room_code
     FROM referral_codes c
     JOIN applications a ON a.phone = c.phone AND a.game_room_id = c.game_room_id AND a.status = 'approved'
     JOIN game_rooms room ON room.id = c.game_room_id AND room.is_active = 1
     WHERE c.code = ?`,
    [code],
  );
  if (!row) return null;
  const gameRoomId = Number(row.game_room_id);
  const settings = await getSettings(executor, gameRoomId);
  const paid = settings.enabled && (await isFeatureOn(gameRoomId, 'referrals', executor));
  // The Referral Championship is separate from the paid bonus, so its links work without it.
  if (!paid && !(await isContestRunning(executor, gameRoomId))) return null;
  if (!paid) settings.friendReward = 0;
  return {
    code: row.code, phone: row.phone, gameRoomId, inviterName: firstNameOf(row.name),
    gameRoom: { name: row.room_name, roomCode: String(row.room_code) }, settings,
  };
}

// Links a friend to the player whose code they used. Runs inside the sign-up's transaction.
// A code that stopped working since the form was sent is ignored: the sign-up still counts.
async function recordReferral(conn, { code, friendPhone, gameRoomId, now = new Date() }) {
  const owner = await findCode(code, conn);
  if (!owner || owner.gameRoomId !== Number(gameRoomId) || owner.phone === friendPhone) return false;
  // One person with two phone numbers usually reuses their email or Player Mobile ID.
  const [[same]] = await conn.query(
    `SELECT 1 AS found FROM applications friend
     JOIN applications other ON other.game_room_id = friend.game_room_id AND other.phone <> friend.phone
       AND (LOWER(TRIM(other.email)) = LOWER(NULLIF(TRIM(friend.email), ''))
         OR LOWER(TRIM(other.player_mobile_id)) = LOWER(NULLIF(TRIM(friend.player_mobile_id), '')))
     WHERE friend.phone = ? AND friend.game_room_id = ? LIMIT 1`,
    [friendPhone, gameRoomId],
  );
  await conn.query(
    `INSERT IGNORE INTO referrals (game_room_id, inviter_phone, friend_phone, code, status, block_reason, joined_at_eastern, joined_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [gameRoomId, owner.phone, friendPhone, owner.code, same ? 'blocked' : 'waiting',
      same ? 'Same email or Player Mobile ID as another player' : null, toEasternWallTime(now.toISOString()), utcString(now)],
  );
  return true;
}

// ---------- Reaching the deposit, and rewards ----------

// What the friend has deposited since signing up. The amount before PayFe's fees counts, so a
// $50 deposit is $50.
const DEPOSITED_SQL = `(SELECT COALESCE(SUM(COALESCE(t.amount_before_fees, t.transaction_amount)), 0) FROM transactions t
  WHERE t.phone = r.friend_phone AND t.game_room_id = r.game_room_id AND t.transaction_type = 'send'
    AND LOWER(TRIM(t.transaction_status)) = 'completed' AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL
    AND t.transaction_datetime >= r.joined_at_eastern)`;

// Whether the friend's ID was checked by staff. A room without Birthday Freeplay has no place to
// check an ID, so nobody is held up there.
const FRIEND_VERIFIED_SQL = `(EXISTS (SELECT 1 FROM customer_birthdays checked
    WHERE checked.customer_phone = r.friend_phone AND checked.game_room_id = r.game_room_id)
  OR NOT ${featureOnSql('r.game_room_id', 'birthday_freeplay')})`;

// A friend who may have nothing free before their ID is checked (bonusRules.js) holds the reward up
// too, whatever the setting: otherwise invented friends would pay, and a real one lose their reward.
const FRIEND_HELD_SQL = `${ID_MISSING_SQL('friend')} AS friend_held`;
const idIsFine = (verified, settings, held = false) => !Number(held) && (!settings.requireId || Boolean(Number(verified)));

// How many deposits a player completed in the last 30 days. `since` is made here, never typed.
const recentDepositsSql = (phoneSql, roomSql, now = new Date()) => {
  const since = toEasternWallTime(new Date(now.getTime() - REGULAR_DAYS * 86400000).toISOString());
  return `(SELECT COUNT(*) FROM transactions own WHERE own.phone = ${phoneSql} AND own.game_room_id = ${roomSql}
    AND own.transaction_type = 'send' AND LOWER(TRIM(own.transaction_status)) = 'completed'
    AND NULLIF(TRIM(own.gr_name), '') IS NOT NULL AND own.transaction_datetime >= '${since}')`;
};

const isRegular = (deposits, settings) => Number(deposits) >= settings.regularDeposits;

// Pure: what the timed check should do with one referral. Supervisors are only asked when the
// friend is verified and has deposited, the inviter is a regular player and has room left this month. Once
// asked, a quiet month for the inviter does not withdraw it; a refund does.
// row: { status, qualified, friendVerified, friendHeld, deposited, minDepositUsed, bothApproved, inviterDeposits, paidThisMonth }
function nextStep(row, settings, running) {
  if (row.status === 'rewarded') return row.deposited + 0.001 < row.minDepositUsed ? 'take_back' : 'none';
  if (row.status !== 'waiting') return 'none';
  const met = row.bothApproved && idIsFine(row.friendVerified, settings, row.friendHeld) && row.deposited + 0.001 >= settings.minDeposit;
  if (!met) return row.qualified ? 'unqualify' : 'none';
  const ready = running && isRegular(row.inviterDeposits, settings) && row.paidThisMonth < settings.monthlyLimit;
  return !row.qualified && ready ? 'qualify' : 'none';
}

async function notifyPlayer(conn, gameRoomId, phone, { title, message, type, key }) {
  await createNotification({
    connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, title, message, type,
    eventKey: key, actionUrl: '/customer/refer',
  });
}

// Gives both rewards. Returns false when the row is no longer waiting for approval.
async function pay(conn, row, settings, actor, now) {
  const { pointsPerDollar } = await loadConfig(conn, row.game_room_id);
  const inviterPoints = settings.inviterReward * pointsPerDollar;
  // The friend gets what their own limit allows; the inviter's was checked before the approval.
  const friendDollars = settings.friendReward ? Math.floor(allowed(await bonusStatus(conn, row.friend_phone, row.game_room_id, { now }), settings.friendReward * pointsPerDollar) / pointsPerDollar) : 0;
  const friendPoints = friendDollars * pointsPerDollar;
  const [result] = await conn.query(
    `UPDATE referrals SET status = 'rewarded', rewarded_at_utc = ?, rewarded_month = ?, decided_by = ?,
       min_deposit_used = ?, inviter_points = ?, friend_points = ?, inviter_dollars = ?, friend_dollars = ?
     WHERE id = ? AND status = 'waiting' AND qualified_at_utc IS NOT NULL`,
    [utcString(now), easternDateString(now).slice(0, 7), actor, settings.minDeposit, inviterPoints, friendPoints,
      settings.inviterReward, friendDollars, row.id],
  );
  if (!result.affectedRows) return false;
  const key = `referral:${row.id}:paid:${now.getTime()}`;
  if (inviterPoints) {
    await notifyPlayer(conn, row.game_room_id, row.inviter_phone, {
      title: 'You earned a referral reward 🎉', type: 'success', key,
      message: `${firstNameOf(row.friend_name)} joined and deposited. You got ${inviterPoints.toLocaleString('en-US')} points ($${settings.inviterReward} game credit).`,
    });
  }
  if (friendPoints) {
    await notifyPlayer(conn, row.game_room_id, row.friend_phone, {
      title: 'Your welcome reward is here 🎉', type: 'success', key,
      message: `Thanks for joining with a friend's invite. You got ${friendPoints.toLocaleString('en-US')} points (${money(friendDollars)} game credit).`,
    });
  }
  return true;
}

const NO_REWARD_SQL = `rewarded_at_utc = NULL, rewarded_month = NULL, min_deposit_used = NULL,
  inviter_points = 0, friend_points = 0, inviter_dollars = 0, friend_dollars = 0`;

async function takeBack(conn, row, now) {
  const [result] = await conn.query(
    `UPDATE referrals SET status = 'waiting', qualified_at_utc = NULL, ${NO_REWARD_SQL} WHERE id = ? AND status = 'rewarded'`,
    [row.id],
  );
  if (!result.affectedRows) return false;
  const key = `referral:${row.id}:back:${now.getTime()}`;
  const notice = { title: 'Referral reward taken back', type: 'warning', key };
  if (Number(row.inviter_points)) {
    await notifyPlayer(conn, row.game_room_id, row.inviter_phone, { ...notice, message: `${firstNameOf(row.friend_name)}'s deposit was refunded, so the points were taken back.` });
  }
  if (Number(row.friend_points)) {
    await notifyPlayer(conn, row.game_room_id, row.friend_phone, { ...notice, message: 'Your deposit was refunded, so your referral points were taken back.' });
  }
  return true;
}

async function askForApproval(conn, row, settings, now) {
  const [result] = await conn.query(
    "UPDATE referrals SET qualified_at_utc = ? WHERE id = ? AND status = 'waiting' AND qualified_at_utc IS NULL",
    [utcString(now), row.id],
  );
  if (!result.affectedRows) return false;
  await notifySupervisors({
    connection: conn,
    gameRoomId: row.game_room_id,
    title: 'Referral reward needs approval',
    message: `${row.friend_name}, invited by ${row.inviter_name}, has ${settings.requireId ? 'verified their ID and ' : ''}deposited $${settings.minDeposit} or more.`,
    eventKey: `referral:${row.id}:approve:${now.getTime()}`,
    actionUrl: '/supervisor/referrals',
    metadata: { kind: 'referral', referralId: Number(row.id), actionLabel: 'Review referral' },
  });
  return true;
}

// The timed check: asks supervisors to approve referrals that met the conditions, and takes
// a reward back when the deposit was refunded. A room that is switched off asks for nothing
// new, but refunds are still followed there.
async function processReferrals({ now = new Date() } = {}) {
  const totals = { toApprove: 0, takenBack: 0 };
  const conn = await db.getConnection();
  const lockName = `${process.env.DB_NAME || 'p4p'}:referrals`;
  let locked = false;
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [lockName]);
    locked = Boolean(Number(lock?.acquired));
    if (!locked) return totals;
    const [rows] = await conn.query(
      `SELECT r.*, friend.name AS friend_name, inviter.name AS inviter_name, ${DEPOSITED_SQL} AS deposited,
              (friend.status = 'approved' AND inviter.status = 'approved') AS both_approved, ${FRIEND_VERIFIED_SQL} AS friend_verified, ${FRIEND_HELD_SQL},
              ${featureOnSql('r.game_room_id', 'referrals')} AS feature_on,
              ${recentDepositsSql('r.inviter_phone', 'r.game_room_id', now)} AS inviter_deposits,
              (SELECT COUNT(*) FROM referrals p WHERE p.inviter_phone = r.inviter_phone AND p.game_room_id = r.game_room_id
                AND p.status = 'rewarded' AND p.rewarded_month = ?) AS paid_this_month
       FROM referrals r
       JOIN applications friend ON friend.phone = r.friend_phone AND friend.game_room_id = r.game_room_id
       JOIN applications inviter ON inviter.phone = r.inviter_phone AND inviter.game_room_id = r.game_room_id
       WHERE r.status = 'waiting' OR (r.status = 'rewarded' AND r.rewarded_at_utc >= ?)
       ORDER BY r.id`,
      [easternDateString(now).slice(0, 7), utcString(new Date(now.getTime() - TAKE_BACK_DAYS * 86400000))],
    );
    const settingsByRoom = new Map();
    for (const row of rows) {
      if (!settingsByRoom.has(row.game_room_id)) settingsByRoom.set(row.game_room_id, await getSettings(conn, row.game_room_id));
      const settings = settingsByRoom.get(row.game_room_id);
      const step = nextStep({
        status: row.status,
        qualified: Boolean(row.qualified_at_utc),
        friendVerified: Boolean(Number(row.friend_verified)),
        friendHeld: Boolean(Number(row.friend_held)),
        deposited: Number(row.deposited),
        minDepositUsed: Number(row.min_deposit_used || 0),
        bothApproved: Boolean(Number(row.both_approved)),
        inviterDeposits: Number(row.inviter_deposits),
        paidThisMonth: Number(row.paid_this_month),
      }, settings, settings.enabled && Boolean(Number(row.feature_on)));
      if (step === 'none') continue;
      try {
        await conn.beginTransaction();
        if (step === 'take_back' && (await takeBack(conn, row, now))) totals.takenBack += 1;
        if (step === 'qualify' && (await askForApproval(conn, row, settings, now))) totals.toApprove += 1;
        if (step === 'unqualify') await conn.query("UPDATE referrals SET qualified_at_utc = NULL WHERE id = ? AND status = 'waiting'", [row.id]);
        await conn.commit();
      } catch (error) {
        // One bad row must not hold up everyone else's.
        await conn.rollback().catch(() => {});
        console.error(`referral ${row.id} failed:`, error);
      }
    }
    return totals;
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    conn.release();
  }
}

function startReferralJobs() {
  const run = () => processReferrals().catch((error) => console.error('referral job failed:', error));
  run();
  setInterval(run, JOB_MINUTES * 60 * 1000).unref();
}

// ---------- What people see ----------

const listSql = () => `SELECT r.id, r.status, r.block_reason, r.inviter_phone, r.friend_phone, r.inviter_points, r.friend_points,
    r.inviter_dollars, r.friend_dollars, r.decided_by,
    DATE_FORMAT(r.joined_at_utc, '%Y-%m-%d %H:%i:%s') AS joined_utc,
    r.qualified_at_utc,
    DATE_FORMAT(r.rewarded_at_utc, '%Y-%m-%d %H:%i:%s') AS rewarded_utc,
    friend.name AS friend_name, friend.status AS friend_status, inviter.name AS inviter_name, ${DEPOSITED_SQL} AS deposited, ${FRIEND_VERIFIED_SQL} AS friend_verified, ${FRIEND_HELD_SQL},
    ${recentDepositsSql('r.inviter_phone', 'r.game_room_id')} AS inviter_deposits
  FROM referrals r
  JOIN applications friend ON friend.phone = r.friend_phone AND friend.game_room_id = r.game_room_id
  JOIN applications inviter ON inviter.phone = r.inviter_phone AND inviter.game_room_id = r.game_room_id`;

// Where a referral stands: blocked, rewarded, signed_up, not_approved, needs_id (the
// friend has to verify their ID), approved (needs deposits), not_regular (the inviter needs more deposits of their own), review (a supervisor
// has to approve the reward) or next_month (it is ready, but
// the player's monthly limit is used up).
function stageOf(row, settings, { paidThisMonth = 0 } = {}) {
  if (row.status === 'blocked' || row.status === 'rewarded') return row.status;
  if (row.friend_status === 'rejected') return 'not_approved';
  if (row.friend_status !== 'approved') return 'signed_up';
  if (!row.qualified_at_utc && !idIsFine(row.friend_verified, settings, row.friend_held)) return 'needs_id';
  if (!row.qualified_at_utc && Number(row.deposited) + 0.001 < settings.minDeposit) return 'approved';
  if (!row.qualified_at_utc && !isRegular(row.inviter_deposits, settings)) return 'not_regular';
  return paidThisMonth >= settings.monthlyLimit ? 'next_month' : 'review';
}

const canApprove = (row, settings, paidThisMonth) => row.status === 'waiting' && Boolean(row.qualified_at_utc) && paidThisMonth < settings.monthlyLimit;

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const actorName = (req) => String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

// The player's own page: their code, their friends (first names only, no amounts), and the
// invite they joined with, if any.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const phone = req.customerPhone;
    const settings = await getSettings(db, gameRoomId);
    const rules = {
      enabled: settings.enabled, requireId: true, minDeposit: settings.minDeposit, inviterReward: settings.inviterReward,
      friendReward: settings.friendReward, monthlyLimit: settings.monthlyLimit, regularDeposits: settings.regularDeposits,
    };
    const [[me]] = await db.query(
      `SELECT a.status, room.room_code, ${recentDepositsSql('a.phone', 'a.game_room_id')} AS deposits
       FROM applications a JOIN game_rooms room ON room.id = a.game_room_id
       WHERE a.phone = ? AND a.game_room_id = ?`,
      [phone, gameRoomId],
    );
    if (me?.status !== 'approved') {
      return res.status(403).json({ success: false, code: 'NOT_APPROVED', message: 'You can invite friends once your account is approved.' });
    }
    const [[sent], [[joined]], { pointsPerDollar }] = await Promise.all([
      db.query(`${listSql()} WHERE r.inviter_phone = ? AND r.game_room_id = ? ORDER BY r.id DESC LIMIT 200`, [phone, gameRoomId]),
      db.query(`${listSql()} WHERE r.friend_phone = ? AND r.game_room_id = ?`, [phone, gameRoomId]),
      loadConfig(db, gameRoomId),
    ]);
    const month = easternDateString().slice(0, 7);
    const paid = sent.filter((row) => row.status === 'rewarded');
    const paidThisMonth = paid.filter((row) => easternDateString(new Date(isoFromUtc(row.rewarded_utc))).slice(0, 7) === month).length;
    return res.json({
      success: true,
      rules: { ...rules, pointsPerDollar },
      code: settings.enabled ? await getOrCreateCode(phone, gameRoomId) : null,
      roomCode: String(me.room_code),
      paidThisMonth,
      myDeposits: Number(me.deposits),
      earned: {
        dollars: paid.reduce((sum, row) => sum + Number(row.inviter_dollars), 0),
        points: paid.reduce((sum, row) => sum + Number(row.inviter_points), 0),
      },
      friends: sent.map((row) => ({
        id: Number(row.id), name: firstNameOf(row.friend_name), stage: stageOf(row, settings, { paidThisMonth }),
        joinedAt: isoFromUtc(row.joined_utc),
        rewardedAt: isoFromUtc(row.rewarded_utc), points: Number(row.inviter_points), dollars: Number(row.inviter_dollars),
      })),
      // The inviter's monthly limit is theirs to know; the friend just sees "review".
      invite: joined ? {
        inviterName: firstNameOf(joined.inviter_name),
        // Only their own side: the inviter's deposits and limit are not theirs to see.
        stage: stageOf({ ...joined, inviter_deposits: Infinity }, settings), deposited: Number(joined.deposited),
        points: Number(joined.friend_points), dollars: Number(joined.friend_dollars),
      } : null,
    });
  } catch (error) {
    return serverError(res, 'load referrals', error);
  }
});

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await getSettings(db, gameRoomId);
    const month = easternDateString().slice(0, 7);
    const [[rows], [paidRows], [[totals]], { pointsPerDollar }, [before]] = await Promise.all([
      db.query(`${listSql()} WHERE r.game_room_id = ? ORDER BY (r.status = 'waiting' AND r.qualified_at_utc IS NOT NULL) DESC, r.id DESC LIMIT 300`, [gameRoomId]),
      db.query(
        `SELECT inviter_phone, COUNT(*) AS paid FROM referrals
         WHERE game_room_id = ? AND status = 'rewarded' AND rewarded_month = ? GROUP BY inviter_phone`,
        [gameRoomId, month],
      ),
      db.query(
        `SELECT COUNT(*) AS friends, COALESCE(SUM(status = 'rewarded'), 0) AS rewarded,
                COALESCE(SUM(status = 'waiting' AND qualified_at_utc IS NOT NULL), 0) AS to_approve,
                COALESCE(SUM(inviter_dollars + friend_dollars), 0) AS cost,
                COALESCE(SUM(CASE WHEN rewarded_month = ? THEN inviter_dollars + friend_dollars ELSE 0 END), 0) AS cost_this_month
         FROM referrals WHERE game_room_id = ?`,
        [month, gameRoomId],
      ),
      loadConfig(db, gameRoomId),
      // Friends who already played through PayFe before they signed up: not really new.
      db.query(
        `SELECT DISTINCT r.id FROM referrals r
         JOIN payfe_transactions p ON p.game_room_id = r.game_room_id AND p.phone = r.friend_phone AND p.occurred_at_utc < r.joined_at_utc
         WHERE r.game_room_id = ?`,
        [gameRoomId],
      ),
    ]);
    const paidBy = new Map(paidRows.map((row) => [row.inviter_phone, Number(row.paid)]));
    const playedBefore = new Set(before.map((row) => Number(row.id)));
    return res.json({
      success: true,
      settings,
      pointsPerDollar,
      totals: { friends: Number(totals.friends), rewarded: Number(totals.rewarded), toApprove: Number(totals.to_approve), cost: Number(totals.cost), costThisMonth: Number(totals.cost_this_month) },
      referrals: rows.map((row) => ({
        id: Number(row.id),
        inviter: { name: row.inviter_name, phone: row.inviter_phone, recentDeposits: Number(row.inviter_deposits) },
        friend: { name: row.friend_name, phone: row.friend_phone, playedBefore: playedBefore.has(Number(row.id)) },
        stage: stageOf(row, settings, { paidThisMonth: paidBy.get(row.inviter_phone) || 0 }),
        deposited: Number(row.deposited),
        canApprove: canApprove(row, settings, paidBy.get(row.inviter_phone) || 0),
        joinedAt: isoFromUtc(row.joined_utc), rewardedAt: isoFromUtc(row.rewarded_utc),
        dollars: Number(row.inviter_dollars) + Number(row.friend_dollars),
        blockReason: row.block_reason || '', decidedBy: row.decided_by || '',
      })),
    });
  } catch (error) {
    return serverError(res, 'load referral list', error);
  }
});

router.put('/settings', requireSupervisorAuth, requireMaster, express.json({ limit: '4kb' }), async (req, res) => {
  const { settings, error: problem } = readSettings(req.body);
  if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const gameRoomId = requestRoomId(req);
    const before = await getSettings(conn, gameRoomId);
    delete before.updatedAt;
    delete before.updatedBy;
    await conn.query(
      `INSERT INTO referral_settings (game_room_id, enabled, require_id, min_deposit, inviter_reward, friend_reward, monthly_limit, regular_deposits, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), require_id = VALUES(require_id), min_deposit = VALUES(min_deposit), inviter_reward = VALUES(inviter_reward),
         friend_reward = VALUES(friend_reward), monthly_limit = VALUES(monthly_limit), regular_deposits = VALUES(regular_deposits),
         updated_at = NOW(), updated_by = VALUES(updated_by)`,
      [gameRoomId, settings.enabled ? 1 : 0, settings.requireId ? 1 : 0, settings.minDeposit, settings.inviterReward, settings.friendReward,
        settings.monthlyLimit, settings.regularDeposits, actorName(req)],
    );
    await writeAuditLog(req.user, 'referral_settings_updated', 'settings', 'referrals', { before, after: settings }, conn);
    const saved = await getSettings(conn, gameRoomId);
    await conn.commit();
    return res.json({ success: true, settings: saved });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save referral settings', error);
  } finally {
    conn.release();
  }
});

// Approve: the reward is given now. Checked again here, because the deposit may have been
// refunded, or another of this player's referrals approved, since the page was opened.
router.post('/:id/approve', requireSupervisorAuth, async (req, res) => {
  const id = Number(req.params.id);
  const gameRoomId = requestRoomId(req);
  const now = new Date();
  const conn = await db.getConnection();
  const refuse = async (status, code, message) => {
    await conn.rollback();
    return res.status(status).json({ success: false, code, message });
  };
  try {
    await conn.beginTransaction();
    const [[found]] = Number.isSafeInteger(id) && id > 0
      ? await conn.query('SELECT inviter_phone FROM referrals WHERE id = ? AND game_room_id = ?', [id, gameRoomId])
      : [[]];
    if (!found) return await refuse(404, 'NOT_FOUND', 'Referral not found.');
    // One approval at a time per player, so two supervisors cannot pass the monthly limit.
    await conn.query('SELECT code FROM referral_codes WHERE phone = ? AND game_room_id = ? FOR UPDATE', [found.inviter_phone, gameRoomId]);
    const [[row]] = await conn.query(
      `SELECT r.*, friend.name AS friend_name, inviter.name AS inviter_name, ${DEPOSITED_SQL} AS deposited,
              (friend.status = 'approved' AND inviter.status = 'approved') AS both_approved, ${FRIEND_VERIFIED_SQL} AS friend_verified, ${FRIEND_HELD_SQL}
       FROM referrals r
       JOIN applications friend ON friend.phone = r.friend_phone AND friend.game_room_id = r.game_room_id
       JOIN applications inviter ON inviter.phone = r.inviter_phone AND inviter.game_room_id = r.game_room_id
       WHERE r.id = ? AND r.game_room_id = ? FOR UPDATE`,
      [id, gameRoomId],
    );
    if (row?.status !== 'waiting') return await refuse(409, 'ALREADY_CHANGED', 'This referral was already changed. Reload the page.');
    const settings = await getSettings(conn, gameRoomId);
    if (!idIsFine(row.friend_verified, settings, row.friend_held)) return await refuse(409, 'NOT_READY', 'This friend has not verified their ID yet.');
    if (!row.qualified_at_utc || !Number(row.both_approved) || Number(row.deposited) + 0.001 < settings.minDeposit) {
      return await refuse(409, 'NOT_READY', `This friend has not deposited $${settings.minDeposit} yet, or a deposit was refunded.`);
    }
    const [[count]] = await conn.query(
      "SELECT COUNT(*) AS paid FROM referrals WHERE inviter_phone = ? AND game_room_id = ? AND status = 'rewarded' AND rewarded_month = ?",
      [row.inviter_phone, gameRoomId, easternDateString(now).slice(0, 7)],
    );
    if (Number(count.paid) >= settings.monthlyLimit) {
      return await refuse(409, 'MONTHLY_LIMIT', `${row.inviter_name} already has ${settings.monthlyLimit} rewarded referrals this month. You can approve this one next month.`);
    }
    if (settings.inviterReward) {
      const bonus = await bonusStatus(conn, row.inviter_phone, gameRoomId, { now });
      const problem = staffRefusal(bonus, row.inviter_name);
      if (problem) return await refuse(409, problem.code, problem.message);
      const { pointsPerDollar } = await loadConfig(conn, gameRoomId);
      if (allowed(bonus, settings.inviterReward * pointsPerDollar) < settings.inviterReward * pointsPerDollar) {
        return await refuse(409, 'BONUS_LIMIT', `${row.inviter_name} is Bronze and has only ${money(bonus.left)} left of this month's ${money(bonus.limit)} of free rewards. You can approve this one next month.`);
      }
    }
    if (!(await pay(conn, row, settings, actorName(req), now))) return await refuse(409, 'ALREADY_CHANGED', 'This referral was already changed. Reload the page.');
    await writeAuditLog(req.user, 'referral_approved', 'customer', row.inviter_phone, {
      referral: id, friend: row.friend_phone, inviterReward: settings.inviterReward, friendReward: settings.friendReward,
    }, conn);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'approve referral', error);
  } finally {
    conn.release();
  }
});

// Block: no reward, and one already given is taken back. Allow: back to waiting, so the next
// check asks for approval if the friend meets the conditions.
router.post('/:id/:action', requireSupervisorAuth, async (req, res, next) => {
  const { action } = req.params;
  if (!['block', 'allow'].includes(action)) return next();
  const id = Number(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[row]] = Number.isSafeInteger(id) && id > 0
      ? await conn.query('SELECT * FROM referrals WHERE id = ? AND game_room_id = ? FOR UPDATE', [id, requestRoomId(req)])
      : [[]];
    if (!row || (action === 'allow') !== (row.status === 'blocked')) {
      await conn.rollback();
      return row
        ? res.status(409).json({ success: false, code: 'ALREADY_CHANGED', message: 'This referral was already changed. Reload the page.' })
        : res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Referral not found.' });
    }
    await conn.query(
      `UPDATE referrals SET status = ?, block_reason = ?, decided_by = ?, qualified_at_utc = NULL, ${NO_REWARD_SQL} WHERE id = ?`,
      [action === 'block' ? 'blocked' : 'waiting', action === 'block' ? 'Blocked by staff' : null, actorName(req), id],
    );
    await writeAuditLog(req.user, action === 'block' ? 'referral_blocked' : 'referral_allowed', 'customer', row.inviter_phone, {
      referral: id, friend: row.friend_phone, pointsTakenBack: Number(row.inviter_points) + Number(row.friend_points),
    }, conn);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, `${action} referral`, error);
  } finally {
    conn.release();
  }
});

// Public, for the sign-up form: who invited you and what you get.
async function lookUpCode(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const found = await findCode(req.params.code);
    if (!found) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'We could not find that referral code.' });
    return res.json({
      success: true, code: found.code, inviterName: found.inviterName, gameRoom: found.gameRoom,
      friendReward: found.settings.friendReward, minDeposit: found.settings.minDeposit,
    });
  } catch (error) {
    return serverError(res, 'look up referral code', error);
  }
}

module.exports = {
  router, getOrCreateCode, getSettings, lookUpCode, startReferralJobs, processReferrals, findCode, recordReferral, cleanCode,
  // For tests.
  nextStep, readSettings, stageOf,
};

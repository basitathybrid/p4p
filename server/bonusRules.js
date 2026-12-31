// Damian's rules for everything free (2026-12-29), the same in every game room:
//   1. Locked until the player has loaded $25 in total: no bonus points, no birthday freeplay and
//      no claims. Deposits from before they signed up count too; a refunded one does not. Staff
//      can unlock a player by hand (bonus_unlocks), for older deposits we have no record of.
//   2. A Bronze player gets at most $25 of free rewards in 30 days: missions,
//      Daily Spin, free games, comment rewards, promos, referrals and birthday freeplay together. Each
//      player's 30 days start on the day they signed up to the room and then every 30 days, at
//      midnight US Eastern.
//   3. Who signs up since 2026-12-31 (applications.id_needed) must also verify their birthday with
//      their ID, once $25 is loaded: each check costs money. An unlock by hand does not replace it.
//      Points they have by then can only be cashback, so claims need the $25 alone. In every game
//      room, also where Birthday Freeplay itself is off.
// Cashback is not free money (it comes from their own deposits), so it is never counted or cut.
// Staff can let a promo skip rule 2 (`noLimit`, Damian 2026-12-31): then every tier gets its full
// points, and they are not counted in the $25 (outside_limit = 1). Rules 1 and 3 always stay.
//
// Everything that gives something asks bonusStatus() first and gives no more than `leftPoints`.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireStaffViewAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { addDays, easternDateString, easternIso } = require('./easternTime');
const { roomFeatures } = require('./roomFeatures');

const UNLOCK_DOLLARS = 25;
const BRONZE_DOLLARS = 25;
const PERIOD_DAYS = 30;
const DEFAULT_RATE = 1000; // as in gameCredit.js
const FREE_FEATURES = ['daily_missions', 'daily_spin', 'free_games', 'promos', 'referrals', 'birthday_freeplay', 'game_credit'];

const money = (value) => `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const LOCKED_TEXT = `Load ${money(UNLOCK_DOLLARS)} in total to unlock free rewards and claims.`;
const ID_TEXT = 'Verify your birthday on the Birthday Rewards page to unlock free rewards.';
const ID_WAIT_TEXT = 'Your ID is being checked. Free rewards unlock once your birthday is verified.';
const dayText = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const LIMIT_TEXT = "You've reached max rewards for this tier. Reach Silver to earn more."; // Damian's words, 2026-12-31

// Pure: the 30 days a player is in: { from, resetsOn }, both days (YYYY-MM-DD, US Eastern).
function periodOf(signedUpDay, today) {
  const passed = Math.floor((Date.parse(today) - Date.parse(signedUpDay)) / 86400000);
  const from = addDays(signedUpDay, Math.max(0, Math.floor(passed / PERIOD_DAYS)) * PERIOD_DAYS);
  return { from, resetsOn: addDays(from, PERIOD_DAYS) };
}

// Pure: where a player stands. `leftPoints` is null when there is no limit. `enough`: the $25 are
// loaded (or unlocked by hand). `idCheck` is 'needed' or 'waiting' (staff look at it) while the
// player still has to be verified, else null.
function decide({ loaded, byHand, tier, usedPoints, birthdayDollars, pointsPerDollar, resetsOn = null, idCheck = null }) {
  const enough = byHand || Math.round(loaded * 100) >= UNLOCK_DOLLARS * 100;
  const unlocked = enough && !idCheck;
  const limited = (tier || 'Bronze') === 'Bronze';
  const used = usedPoints + Math.round(birthdayDollars * pointsPerDollar);
  const leftPoints = !unlocked ? 0 : limited ? Math.max(0, BRONZE_DOLLARS * pointsPerDollar - used) : null;
  return {
    unlocked, enough, idCheck, byHand, loaded, needed: UNLOCK_DOLLARS, tier: tier || 'Bronze', limit: limited ? BRONZE_DOLLARS : null,
    resetsOn: limited ? resetsOn : null,
    used: Math.floor((used * 100) / pointsPerDollar) / 100,
    leftPoints,
    left: leftPoints === null ? null : Math.floor((leftPoints * 100) / pointsPerDollar) / 100,
  };
}

// What can be given of `points`: all, what is left of the 30 days, or 0. `noLimit`: a promo that skips the $25 limit.
const allowed = (status, points, noLimit = false) => (status.leftPoints === null || (noLimit && status.unlocked) ? points : Math.min(points, status.leftPoints));

// Only the $25: for claims, and for the ID check itself.
const loadRefusal = (status) => (status.enough ? null : { code: 'BONUS_LOCKED', message: LOCKED_TEXT });

// Why nothing can be given, in one word for the pages: 'locked', 'id', 'limit' or null.
const heldBy = (status, noLimit = false) => (!status.enough ? 'locked' : !status.unlocked ? 'id' : status.leftPoints === 0 && !noLimit ? 'limit' : null);

// Why nothing can be given, for the player; null when something can.
const refusal = (status) => loadRefusal(status) || (!status.unlocked ? { code: 'BONUS_ID', message: status.idCheck === 'waiting' ? ID_WAIT_TEXT : ID_TEXT }
  : status.leftPoints === 0 ? { code: 'BONUS_LIMIT', message: LIMIT_TEXT } : null);

// The same for staff, about a player.
const staffRefusal = (status, name, noLimit = false) => (!status.enough
  ? { code: 'BONUS_LOCKED', message: `${name} has loaded ${money(status.loaded)} of the ${money(UNLOCK_DOLLARS)} that unlocks free rewards. You can unlock them in Player Details.` }
  : !status.unlocked ? { code: 'BONUS_ID', message: status.idCheck === 'waiting' ? `${name}'s ID is waiting on the ID Verifications page. Free rewards unlock once it is approved.` : `${name} is a new player and has not verified their birthday yet. Free rewards unlock after that.` }
  : status.leftPoints === 0 && !noLimit ? { code: 'BONUS_LIMIT', message: `${name} is Bronze and already got ${money(BRONZE_DOLLARS)} of free rewards.${status.resetsOn ? ` It starts again on ${dayText(status.resetsOn)}.` : ''}` } : null);

const REFUNDED_SQL = `EXISTS (SELECT 1 FROM payfe_transactions refund WHERE refund.refund_of_reference_id = p.reference_id
  AND refund.kind = 'refund' AND LOWER(refund.transaction_status) = 'completed')`;

// Everything the player ever sent to the room: PayFe's record since our sync began (also from before
// the sign-up), the deposits from before the sync (payfePastDeposits.js), and deposits that came in
// another way (the old CSV upload). Each once, and before PayFe's fees.
const LOADED_SQL = `(SELECT COALESCE(SUM(COALESCE(p.amount_usd, p.net_amount_usd)), 0) FROM payfe_transactions p
    WHERE p.phone = ? AND p.game_room_id = ? AND p.kind = 'payment' AND LOWER(p.transaction_type) = 'send'
      AND LOWER(TRIM(p.transaction_status)) = 'completed' AND NULLIF(TRIM(p.gr_name), '') IS NOT NULL AND NOT ${REFUNDED_SQL})
  + (SELECT COALESCE(SUM(past.amount_usd), 0) FROM payfe_past_deposits past
    WHERE past.phone = ? AND past.game_room_id = ? AND past.refunded = 0
      AND NOT EXISTS (SELECT 1 FROM payfe_transactions same WHERE same.game_room_id = past.game_room_id
        AND (same.reference_id = past.reference_id OR (same.transaction_id = past.transaction_id AND same.kind = 'refund' AND LOWER(same.transaction_status) = 'completed'))))
  + (SELECT COALESCE(SUM(COALESCE(t.amount_before_fees, t.transaction_amount)), 0) FROM transactions t
    WHERE t.phone = ? AND t.game_room_id = ? AND t.transaction_type = 'send' AND LOWER(TRIM(t.transaction_status)) = 'completed'
      AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM payfe_transactions same WHERE same.transaction_id = t.transaction_id AND same.game_room_id = t.game_room_id)
      AND NOT EXISTS (SELECT 1 FROM payfe_past_deposits same WHERE same.transaction_id = t.transaction_id AND same.game_room_id = t.game_room_id))`;

// A member who must verify their birthday first and has not yet. `a` is their applications row.
const ID_MISSING_SQL = (a) => `(${a}.id_needed = 1
  AND NOT EXISTS (SELECT 1 FROM customer_birthdays checked WHERE checked.customer_phone = ${a}.phone AND checked.game_room_id = ${a}.game_room_id))`;

async function readPlayer(conn, phone, gameRoomId, now) {
  const { shownTierSql, freeTierNow } = require('./tierWelcome'); // loaded here: it needs the missions, which need this file
  const player = [phone, gameRoomId];
  const [[member]] = await conn.query(
    `SELECT DATE_FORMAT(COALESCE(signed_up_at_utc, submitted_at), '%Y-%m-%dT%H:%i:%sZ') AS signed_up FROM applications WHERE phone = ? AND game_room_id = ?`, player,
  );
  const { from, resetsOn } = periodOf(easternDateString(member ? new Date(member.signed_up) : now), easternDateString(now));
  const fromUtc = new Date(easternIso(`${from} 00:00:00`)).toISOString().slice(0, 19).replace('T', ' ');
  // created_at and given_at are the database's own local time.
  const local = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';
  const [[row]] = await conn.query(
    `SELECT ${LOADED_SQL} AS loaded,
       EXISTS (SELECT 1 FROM bonus_unlocks WHERE phone = ? AND game_room_id = ?) AS by_hand,
       (SELECT CASE WHEN NOT ${ID_MISSING_SQL('a')} THEN NULL
          WHEN EXISTS (SELECT 1 FROM birthday_verifications v WHERE v.customer_phone = a.phone AND v.game_room_id = a.game_room_id AND v.status = 'pending') THEN 'waiting'
          ELSE 'needed' END FROM applications a WHERE a.phone = ? AND a.game_room_id = ?) AS id_check,
       (SELECT ${shownTierSql('u')} FROM customer_usage u WHERE u.phone = ? AND u.game_room_id = ?) AS tier,
       (SELECT points_per_dollar FROM game_credit_settings WHERE game_room_id = ?) AS rate,
       (SELECT COALESCE(SUM(points), 0) FROM customer_points_ledger WHERE phone = ? AND game_room_id = ? AND created_at >= ${local})
         + (SELECT COALESCE(SUM(points), 0) FROM daily_spins WHERE phone = ? AND game_room_id = ? AND created_at >= ${local})
         + (SELECT COALESCE(SUM(points), 0) FROM mini_game_runs WHERE phone = ? AND game_room_id = ? AND created_at >= ${local})
         + (SELECT COALESCE(SUM(points), 0) FROM feed_comment_awards WHERE phone = ? AND game_room_id = ? AND created_at >= ${local} AND status = 'given' AND outside_limit = 0)
         + (SELECT COALESCE(SUM(points), 0) FROM promo_awards WHERE phone = ? AND game_room_id = ? AND created_at >= ${local} AND status = 'given' AND outside_limit = 0)
         + (SELECT COALESCE(SUM(inviter_points), 0) FROM referrals WHERE inviter_phone = ? AND game_room_id = ? AND rewarded_at_utc >= ? AND status = 'rewarded')
         + (SELECT COALESCE(SUM(friend_points), 0) FROM referrals WHERE friend_phone = ? AND game_room_id = ? AND rewarded_at_utc >= ? AND status = 'rewarded') AS points,
       (SELECT COALESCE(SUM(amount), 0) FROM birthday_freeplay_grants WHERE customer_phone = ? AND game_room_id = ? AND given_at >= ${local} AND status = 'given') AS birthday`,
    [...player, ...player, ...player, ...player, ...player, ...player, gameRoomId, ...Array(8).fill([...player, fromUtc]).flat()],
  );
  // A player who has not deposited since signing up may have no customer_usage row.
  const tier = row.tier || await freeTierNow(conn, gameRoomId, phone) || 'Bronze';
  return {
    loaded: Number(row.loaded), byHand: Boolean(Number(row.by_hand)), idCheck: row.id_check || null, tier,
    usedPoints: Number(row.points), birthdayDollars: Number(row.birthday), pointsPerDollar: Number(row.rate) || DEFAULT_RATE, resetsOn,
  };
}

async function bonusStatus(conn, phone, gameRoomId, { now = new Date() } = {}) {
  if (!gameRoomId) throw new Error('bonusStatus needs the game room.');
  // Through module.exports so tests that are not about these rules can have a player without limits.
  return decide(await module.exports.readPlayer(conn, phone, gameRoomId, now));
}

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

// For the player's notice. Null when they are not approved, or the room gives nothing free.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [features, [[account]]] = await Promise.all([
      roomFeatures(gameRoomId), db.query("SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved'", [req.customerPhone, gameRoomId]),
    ]);
    if (!account || !FREE_FEATURES.some((key) => features[key])) return res.json({ success: true, bonus: null });
    return res.json({ success: true, bonus: await bonusStatus(db, req.customerPhone, gameRoomId) });
  } catch (error) {
    return serverError(res, 'load bonus status', error);
  }
});

const findPlayer = async (conn, phone, gameRoomId) => {
  const [[player]] = await conn.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
  return player;
};
const notFound = (res) => res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Player not found.' });

router.get('/players/:phone', requireStaffViewAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    if (!(await findPlayer(db, req.params.phone, gameRoomId))) return notFound(res);
    const [bonus, [[unlock]]] = await Promise.all([
      bonusStatus(db, req.params.phone, gameRoomId),
      db.query('SELECT unlocked_by AS name FROM bonus_unlocks WHERE phone = ? AND game_room_id = ?', [req.params.phone, gameRoomId]),
    ]);
    return res.json({ success: true, bonus: { ...bonus, unlockedBy: unlock?.name || null } });
  } catch (error) {
    return serverError(res, 'load player bonus status', error);
  }
});

// Unlock by hand, or take that back (then only what they loaded counts again).
router.put('/players/:phone', requireSupervisorAuth, requireMaster, express.json({ limit: '1kb' }), async (req, res) => {
  const { phone } = req.params;
  const gameRoomId = requestRoomId(req);
  const { unlocked } = req.body || {};
  if (typeof unlocked !== 'boolean') return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose locked or unlocked.' });
  const actor = String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
  try {
    if (!(await findPlayer(db, phone, gameRoomId))) return notFound(res);
    const [result] = unlocked
      ? await db.query('INSERT IGNORE INTO bonus_unlocks (phone, game_room_id, unlocked_by) VALUES (?, ?, ?)', [phone, gameRoomId, actor])
      : await db.query('DELETE FROM bonus_unlocks WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    if (result.affectedRows) await writeAuditLog(req.user, unlocked ? 'free_rewards_unlocked' : 'free_rewards_unlock_removed', 'customer', phone, {});
    return res.json({ success: true, bonus: { ...await bonusStatus(db, phone, gameRoomId), unlockedBy: unlocked ? actor : null } });
  } catch (error) {
    return serverError(res, 'unlock player bonus', error);
  }
});

module.exports = { router, UNLOCK_DOLLARS, BRONZE_DOLLARS, ID_MISSING_SQL, LOCKED_TEXT, allowed, bonusStatus, dayText, decide, heldBy, LIMIT_TEXT, loadRefusal, money, periodOf, readPlayer, refusal, staffRefusal };

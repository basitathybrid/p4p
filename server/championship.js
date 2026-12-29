// The 30 Day Referral Championship (Damian, 2026-12-29): the player with the most qualified
// referrals wins the prize, at first a TV. Everything is counted from what the app stores, each time it is asked, so
// nothing can run out of step. Purchases, deposits and play are never read here: the official
// rules say that they do not matter.
//
// A referral qualifies when the friend joined in the contest period with the player's link, is
// new to Play4Perks, was approved by the staff (that is the account check) and opened the app on
// enough separate days in the period. A day runs from 5 AM to 5 AM Eastern, as for missions.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { getOrCreateCode } = require('./referrals');
const { addDays } = require('./easternTime');
const { PRIZE, contestTimes, contestState, getContest } = require('./championshipState');
const { prizePicture } = require('./promoPicture');

const TOP = 4;
const STAFF_TOP = 200;
const MAX_DAYS = 92;

// ---------- Rules (pure) ----------

const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
const whole = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const daysIn = ({ start, end }) => Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;

// The prize as the staff typed it. An app opened before prizes could change sends none: it stays.
function readPrize(body) {
  if (PRIZE.every((key) => body?.[key] === undefined)) return { prize: {} };
  const [prizeName, prizeFull] = [body.prizeName, body.prizeFull].map((value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''));
  const { prizeValue } = body;
  if (!prizeName || prizeName.length > 30) return { error: 'The prize needs a name of 30 letters at most.' };
  if (!prizeFull || prizeFull.length > 80) return { error: 'The full name of the prize can have 80 letters at most.' };
  if (typeof prizeValue !== 'number' || !(prizeValue >= 1 && prizeValue <= 100000) || Math.abs(prizeValue * 100 - Math.round(prizeValue * 100)) > 1e-6) return { error: 'The retail value must be from $1 to $100,000.' };
  return { prize: { prizeName, prizeFull, prizeValue } };
}

function readRules(body) {
  const { start, end, loginDays, minReferrals } = body || {};
  if (typeof start !== 'string' || typeof end !== 'string' || !isDay(start) || !isDay(end)) return { error: 'Choose the first and the last day.' };
  const length = daysIn({ start, end });
  if (length < 1) return { error: 'The last day must be after the first day.' };
  if (length > MAX_DAYS) return { error: `The contest can run for ${MAX_DAYS} days at most.` };
  if (!whole(loginDays, 1, 60)) return { error: 'The days a friend must sign in must be from 1 to 60.' };
  if (loginDays > length) return { error: 'The contest is shorter than the days a friend must sign in.' };
  if (!whole(minReferrals, 1, 1000)) return { error: 'The least referrals to win must be from 1 to 1,000.' };
  const { prize, error } = readPrize(body);
  return error ? { error } : { rules: { start, end, loginDays, minReferrals, ...prize } };
}

// "Mike J.": other players see no more than this.
function shortName(name) {
  const [first, ...rest] = String(name || '').trim().split(/\s+/);
  return rest.length ? `${first} ${rest.at(-1)[0].toUpperCase()}.` : first || 'A player';
}

// Where one referral stands: { stage, at } with stage blocked | removed | not_new | not_approved | waiting
// (for the staff's approval) | active (needs more days) | qualified. `at` is when it qualified.
// row: { blocked, out, isNew, status, approvedAt, logins: [first sign-in of each day] } in milliseconds.
function referralStage(row, rules, endsAt) {
  if (row.blocked) return { stage: 'blocked' };
  if (row.out) return { stage: 'removed' };
  if (!row.isNew) return { stage: 'not_new' };
  if (row.status === 'rejected') return { stage: 'not_approved' };
  if (row.status !== 'approved' || row.approvedAt >= endsAt) return { stage: 'waiting' };
  const logins = [...row.logins].sort((a, b) => a - b);
  if (logins.length < rules.loginDays) return { stage: 'active' };
  return { stage: 'qualified', at: Math.max(row.approvedAt, logins[rules.loginDays - 1]) };
}

// The players in order: most qualified referrals first; with the same number, whoever reached it
// first. Players that staff took out have no rank. rows: one for each referral.
function standings(rows, rules, endsAt, outPhones = new Set()) {
  const players = new Map();
  for (const row of rows) {
    if (!players.has(row.phone)) players.set(row.phone, { phone: row.phone, name: row.name, out: outPhones.has(row.phone), qualified: 0, pending: 0, reachedAt: 0, referrals: [] });
    const player = players.get(row.phone);
    const { stage, at } = referralStage(row, rules, endsAt);
    if (stage === 'qualified') { player.qualified += 1; player.reachedAt = Math.max(player.reachedAt, at); }
    if (stage === 'waiting' || stage === 'active') player.pending += 1;
    player.referrals.push({ id: row.id, name: row.friendName, phone: row.friendPhone, stage, days: row.logins.length, joinedAt: row.joinedAt });
  }
  let rank = 0;
  return [...players.values()]
    .sort((a, b) => a.out - b.out || b.qualified - a.qualified || a.reachedAt - b.reachedAt || b.pending - a.pending || (a.phone < b.phone ? -1 : 1))
    .map((player) => ({ ...player, rank: player.out || !player.qualified ? null : (rank += 1) }));
}

// ---------- Reading ----------

async function loadStandings(conn, gameRoomId, rules) {
  const { startsAt, endsAt } = contestTimes(rules);
  const from = `${rules.start} 00:00:00`;
  const until = `${addDays(rules.end, 1)} 00:00:00`;
  const [[rows], [logins], [outs]] = await Promise.all([
    conn.query(
      `SELECT r.id, r.inviter_phone, r.friend_phone, r.status AS referral_status, DATE_FORMAT(r.joined_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS joined_at,
              inviter.name AS inviter_name, friend.name AS friend_name, friend.status, UNIX_TIMESTAMP(friend.reviewed_at) AS approved_at,
              EXISTS (SELECT 1 FROM applications other WHERE other.phone = r.friend_phone AND other.game_room_id <> r.game_room_id AND other.submitted_at < friend.submitted_at) AS played_elsewhere
       FROM referrals r
       JOIN applications inviter ON inviter.phone = r.inviter_phone AND inviter.game_room_id = r.game_room_id AND inviter.status = 'approved'
       JOIN applications friend ON friend.phone = r.friend_phone AND friend.game_room_id = r.game_room_id
       WHERE r.game_room_id = ? AND r.joined_at_eastern >= ? AND r.joined_at_eastern < ? ORDER BY r.id`,
      [gameRoomId, from, until],
    ),
    conn.query(
      `SELECT d.phone, UNIX_TIMESTAMP(MIN(d.created_at)) AS at FROM customer_login_days d
       JOIN referrals r ON r.friend_phone = d.phone AND r.game_room_id = d.game_room_id AND r.joined_at_eastern >= ? AND r.joined_at_eastern < ?
       WHERE d.game_room_id = ? AND d.activity_date BETWEEN ? AND ? GROUP BY d.phone, d.activity_date`,
      [from, until, gameRoomId, addDays(rules.start, -1), rules.end],
    ),
    conn.query('SELECT phone, referral_id FROM championship_exclusions WHERE game_room_id = ?', [gameRoomId]),
  ]);
  const [starts, ends] = [Date.parse(startsAt), Date.parse(endsAt)];
  const loginsOf = new Map();
  for (const { phone, at } of logins) {
    const time = Number(at) * 1000;
    if (time >= starts && time < ends) loginsOf.set(phone, [...(loginsOf.get(phone) || []), time]);
  }
  const outPlayers = new Set(outs.filter((row) => !Number(row.referral_id)).map((row) => row.phone));
  const outReferrals = new Set(outs.map((row) => Number(row.referral_id)).filter(Boolean));
  return standings(rows.map((row) => ({
    id: Number(row.id), phone: row.inviter_phone, name: row.inviter_name, friendPhone: row.friend_phone, friendName: row.friend_name,
    // Blocked on the Refer a Friend page: the same person with a second account, or by staff.
    blocked: row.referral_status === 'blocked', out: outReferrals.has(Number(row.id)),
    isNew: !Number(row.played_elsewhere), status: row.status, joinedAt: row.joined_at,
    approvedAt: row.approved_at ? Number(row.approved_at) * 1000 : Date.parse(row.joined_at),
    logins: loginsOf.get(row.friend_phone) || [],
  })), rules, ends, outPlayers);
}

// For the player's home and Promos pages, or null.
async function contestCard(conn, gameRoomId) {
  const contest = await getContest(conn, gameRoomId);
  if (!contest?.enabled) return null;
  const { start, end, prizeName } = contest.rules;
  return { state: contestState(contest.rules), ...contestTimes(contest.rules), rules: { start, end, prizeName }, picture: await prizePicture(gameRoomId), winner: contest.winner };
}

// ---------- Routes ----------

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const actorName = (req) => String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
};
const notHere = (res) => refuse(res, 404, 'NOT_FOUND', 'The Referral Championship is not running here.');

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const phone = req.customerPhone;
    const contest = await getContest(db, gameRoomId);
    if (!contest?.enabled) return notHere(res);
    const [[me]] = await db.query('SELECT a.status, room.room_code FROM applications a JOIN game_rooms room ON room.id = a.game_room_id WHERE a.phone = ? AND a.game_room_id = ?', [phone, gameRoomId]);
    if (me?.status !== 'approved') return refuse(res, 403, 'NOT_APPROVED', 'You can take part once your account is approved.');
    const players = await loadStandings(db, gameRoomId, contest.rules);
    const [[out]] = await db.query('SELECT 1 AS found FROM championship_exclusions WHERE game_room_id = ? AND phone = ? AND referral_id = 0', [gameRoomId, phone]);
    const mine = players.find((player) => player.phone === phone);
    const line = (player) => ({ rank: player.rank, name: shortName(player.name), qualified: player.qualified, you: player.phone === phone });
    const ranked = players.filter((player) => player.rank);
    const top = ranked.slice(0, TOP).map(line);
    if (mine?.rank > TOP) top.push(line(mine));
    return res.json({
      success: true, state: contestState(contest.rules), ...contestTimes(contest.rules), rules: contest.rules, picture: await prizePicture(gameRoomId), winner: contest.winner,
      me: { qualified: mine?.qualified || 0, pending: mine?.pending || 0, rank: mine?.rank || null, out: Boolean(out) },
      top, code: await getOrCreateCode(phone, gameRoomId), roomCode: String(me.room_code),
    });
  } catch (error) {
    return serverError(res, 'load championship', error);
  }
});

const forStaff = async (conn, gameRoomId) => {
  const contest = await getContest(conn, gameRoomId);
  if (!contest) return { contest: null };
  return { contest: { ...contest, picture: await prizePicture(gameRoomId), state: contestState(contest.rules), ...contestTimes(contest.rules), players: contest.removed ? [] : (await loadStandings(conn, gameRoomId, contest.rules)).slice(0, STAFF_TOP) } };
};

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    return res.json({ success: true, ...await forStaff(db, requestRoomId(req)) });
  } catch (error) {
    return serverError(res, 'load championship for staff', error);
  }
});

// Runs `work(conn, contest)` with the contest locked. It returns { refused: [status, code, message] } to undo it.
async function change(req, res, what, work) {
  const gameRoomId = requestRoomId(req);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM game_rooms WHERE id = ? FOR UPDATE', [gameRoomId]);
    const contest = await getContest(conn, gameRoomId);
    const refused = contest ? (await work(conn, contest, gameRoomId))?.refused : [404, 'NOT_FOUND', 'The Referral Championship is not available in this game room.'];
    if (refused) {
      await conn.rollback();
      return refuse(res, ...refused);
    }
    await conn.commit();
    return res.json({ success: true, ...await forStaff(conn, gameRoomId) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, what, error);
  } finally {
    conn.release();
  }
}

const json = express.json({ limit: '4kb' });

router.put('/settings', requireSupervisorAuth, requireMaster, json, (req, res) => {
  const { rules: sent, error } = readRules(req.body);
  const enabled = req.body?.enabled;
  if (error || typeof enabled !== 'boolean') return refuse(res, 400, 'VALIDATION_ERROR', error || 'Choose on or off.');
  return change(req, res, 'save championship', async (conn, before, gameRoomId) => {
    const rules = { ...before.rules, ...sent };
    const changed = JSON.stringify(Object.entries(rules).sort()) !== JSON.stringify(Object.entries(before.rules).sort());
    // Players joined under these rules, so they stay as they are while it runs.
    if (changed && before.enabled && contestState(before.rules) === 'on') return { refused: [409, 'RUNNING', 'The contest has started, so its rules can no longer change.'] };
    if (enabled && !before.enabled && contestState(rules) === 'over') return { refused: [400, 'VALIDATION_ERROR', 'The last day is already over. Choose later days first.'] };
    if (before.winner && rules.start === before.rules.start && PRIZE.some((key) => rules[key] !== before.rules[key])) return { refused: [409, 'FINISHED', 'This contest already has its winner. For a new prize, choose the first day of the next contest too.'] };
    // Other dates are a new contest, which has no winner yet.
    const winner = changed && rules.start !== before.rules.start ? null : before.winner;
    await conn.query(
      `INSERT INTO championships (game_room_id, enabled, removed, rules, winner, switched_on_utc, updated_by) VALUES (?, ?, 0, ?, ?, IF(?, UTC_TIMESTAMP(), NULL), ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), removed = 0, rules = VALUES(rules), winner = VALUES(winner),
         switched_on_utc = IF(?, UTC_TIMESTAMP(), switched_on_utc), updated_by = VALUES(updated_by)`,
      [gameRoomId, enabled ? 1 : 0, JSON.stringify(rules), winner && JSON.stringify(winner), enabled, actorName(req), enabled && !before.enabled],
    );
    await writeAuditLog(req.user, before.enabled === enabled ? 'promo_updated' : enabled ? 'promo_started' : 'promo_stopped', 'settings', 'championship', {
      promo: 'Referral Championship', before: { enabled: before.enabled, ...before.rules }, after: { enabled, ...rules },
    }, conn);
    return null;
  });
});

// Off the staff's list; it must be switched off first. The referrals and what staff decided stay.
router.post('/remove', requireSupervisorAuth, requireMaster, (req, res) => change(req, res, 'remove championship', async (conn, before, gameRoomId) => {
  if (before.enabled) return { refused: [409, 'STILL_ON', 'Switch the promo off first. Only a hidden promo can be removed.'] };
  await conn.query('UPDATE championships SET removed = 1, updated_by = ? WHERE game_room_id = ?', [actorName(req), gameRoomId]);
  await writeAuditLog(req.user, 'promo_removed', 'settings', 'championship', { promo: 'Referral Championship' }, conn);
  return null;
}));

// Takes a player (referralId 0) or one referral out of the contest, or puts it back.
router.put('/exclusions', requireSupervisorAuth, requireMaster, json, (req, res) => {
  const { phone, referralId = 0, out } = req.body || {};
  if (typeof phone !== 'string' || !whole(referralId, 0, Number.MAX_SAFE_INTEGER) || typeof out !== 'boolean') return refuse(res, 400, 'VALIDATION_ERROR', 'Choose a player or a referral.');
  return change(req, res, 'change championship entry', async (conn, contest, gameRoomId) => {
    if (contest.winner) return { refused: [409, 'FINISHED', 'The winner is already announced.'] };
    const [[found]] = await conn.query('SELECT id FROM referrals WHERE game_room_id = ? AND inviter_phone = ? AND (id = ? OR ? = 0) LIMIT 1', [gameRoomId, phone, referralId, referralId]);
    if (!found) return { refused: [404, 'NOT_FOUND', 'This player or referral was not found.'] };
    if (out) await conn.query('INSERT IGNORE INTO championship_exclusions (game_room_id, phone, referral_id, decided_by) VALUES (?, ?, ?, ?)', [gameRoomId, phone, referralId, actorName(req)]);
    else await conn.query('DELETE FROM championship_exclusions WHERE game_room_id = ? AND phone = ? AND referral_id = ?', [gameRoomId, phone, referralId]);
    await writeAuditLog(req.user, out ? 'championship_taken_out' : 'championship_put_back', 'customer', phone, referralId ? { referral: referralId } : { player: true }, conn);
    return null;
  });
});

// The official announcement: only after the end, and only for the player the rules make the winner.
router.post('/winner', requireSupervisorAuth, requireMaster, json, (req, res) => change(req, res, 'announce championship winner', async (conn, contest, gameRoomId) => {
  if (contest.winner) return { refused: [409, 'FINISHED', 'The winner is already announced.'] };
  if (!contest.enabled || contestState(contest.rules) !== 'over') return { refused: [409, 'RUNNING', 'The contest is not over yet.'] };
  const [first] = await loadStandings(conn, gameRoomId, contest.rules);
  if (!first?.rank || first.qualified < contest.rules.minReferrals) return { refused: [409, 'NO_WINNER', `Nobody reached ${contest.rules.minReferrals} qualified referrals.`] };
  if (first.phone !== req.body?.phone) return { refused: [409, 'ALREADY_CHANGED', 'The ranking has changed. Reload the page and look again.'] };
  await conn.query('UPDATE championships SET winner = ?, updated_by = ? WHERE game_room_id = ?', [JSON.stringify({ name: shortName(first.name), qualified: first.qualified }), actorName(req), gameRoomId]);
  await createNotification({
    connection: conn, gameRoomId, recipientRole: 'customer', recipientId: first.phone, type: 'success', title: `You won the ${contest.rules.prizeName}! 🏆`,
    message: `You had the most qualified referrals (${first.qualified}) in the Referral Championship. Our team will contact you about the delivery.`,
    eventKey: `promo:champion:${contest.rules.start}`, actionUrl: '/customer/championship', metadata: { kind: 'promo', actionLabel: 'See the results' },
  });
  await writeAuditLog(req.user, 'championship_winner', 'customer', first.phone, { qualified: first.qualified }, conn);
  return null;
}));

module.exports = { router, readRules, readPrize, shortName, referralStage, standings, loadStandings, contestCard };

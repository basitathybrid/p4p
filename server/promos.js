// Promos that supervisors switch on and off:
//   first_players  the first N players who deposit at least $X get points
//   happy_hour     deposits of at least $X between two hours (US Eastern) get points
//   login_bonus    the first N players who open the app get points, once in their life in a room;
//                  it needs no deposit, so decide() has nothing to do with it (see giveLoginBonus)
//
// Each time a promo is switched on it starts a new run (promo_runs). A run keeps every version of
// its rules with the time it was saved, so a change only counts for deposits made after it.
//
// decide() is the only place that says who gets what. It goes through the deposits in the order
// PayFe says they were sent. A deposit is "checking" for the first minutes, because one that was
// sent earlier can still arrive; after that it is given (or waits for a supervisor). A happy hour
// without a player limit has no places to lose, so its points are given at once. A deposit
// that fits both promos gets the bigger one. What was given stays given: a deposit that shows up
// late never takes a place away from someone.
//
// promo_awards holds one row per deposit at most, so no deposit is ever paid twice. The points
// count toward a player's balance only while the row is 'given' (see getPointsSummary).
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { loadConfig } = require('./gameCredit');
const { allowed, bonusStatus, heldBy, staffRefusal } = require('./bonusRules');
const { addDays, easternDateString, easternIso, toEasternWallTime } = require('./easternTime');
const { isFeatureOn } = require('./roomFeatures');
const { promoPictures } = require('./promoPicture');

const KINDS = ['first_players', 'happy_hour', 'login_bonus'];
const NAMES = { first_players: 'First players bonus', happy_hour: 'Happy hour', login_bonus: 'Login bonus' };
const JOB_SECONDS = 60;
const SETTLE_MINUTES = 10;
// How long after a run ends, or after a happy hour, a deposit may still arrive and count. PayFe is
// read again for the last 25 hours.
const LATE_HOURS = 26;
// Refunds take points back for this long, as for Refer a Friend.
const TAKE_BACK_DAYS = 90;
const MISSED_BEFORE_MINUTES = 60;
const LIST_LIMIT = 500;
// How long players see that a promo has ended.
const ENDED_HOURS = 24;
const ENDED_FULL = 'All places taken';
// Why a player got nothing, the closest miss first.
const REASON_ORDER = ['new', 'full', 'other_promo', 'refunded', 'removed', 'not_completed', 'too_late', 'too_early', 'locked', 'limit', 'too_small', 'outside_hours'];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

// The staff's own title for players. Empty: the title is made from the settings.
const MAX_TITLE = 60;

const DEFAULTS = {
  first_players: { players: 300, minDeposit: 100, points: 1000, times: 1, approval: false, noLimit: false, title: '' },
  happy_hour: { players: 0, minDeposit: 50, points: 3000, times: 1, approval: false, noLimit: true, title: '', fromHour: 20, toHour: 21, days: ALL_DAYS, lastDay: null },
  login_bonus: { players: 50, minDeposit: 0, points: 500, times: 1, approval: false, noLimit: false, title: '' },
};

// Every tier gets the full points, also a Bronze player whose $25 of free rewards are used up. Rules
// from before this setting have no answer: then the usual one of the promo counts.
const skipsLimit = (kind, rules) => rules.noLimit ?? DEFAULTS[kind].noLimit;

const wall = (date) => toEasternWallTime(date.toISOString());
const minutesBefore = (date, minutes) => new Date(date.getTime() - minutes * 60000);
const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const cents = (value) => Math.round(Number(value || 0) * 100);
const isCompleted = (status) => String(status || '').trim().toLowerCase() === 'completed';
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const whole = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

// ---------- Rules (pure) ----------

// The settings from the form, or what is wrong with them.
function readSettings(kind, body, today = easternDateString()) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether the promo is on or off.' };
  const login = kind === 'login_bonus';
  const rules = { players: body.players, minDeposit: login ? 0 : body.minDeposit, points: body.points, times: login ? 1 : body.times, approval: login ? false : body.approval, noLimit: body.noLimit ?? DEFAULTS[kind].noLimit, title: body.title ?? '' };
  if (kind !== 'happy_hour' && !whole(rules.players, 1, 100000)) return { error: 'The number of players must be a whole number from 1 to 100,000.' };
  if (kind === 'happy_hour' && !whole(rules.players, 0, 100000)) return { error: 'The most players a day must be a whole number up to 100,000, or empty for no limit.' };
  if (!login && !whole(rules.minDeposit, 1, 100000)) return { error: 'The minimum deposit must be a whole dollar amount from $1 to $100,000.' };
  if (!whole(rules.points, 1, 1000000)) return { error: 'The points must be a whole number from 1 to 1,000,000.' };
  if (![0, 1, 2].includes(rules.times)) return { error: 'Choose how often each player gets it.' };
  if (typeof rules.approval !== 'boolean') return { error: 'Choose how the points are given.' };
  if (typeof rules.noLimit !== 'boolean') return { error: 'Choose whether every tier gets the full points.' };
  if (typeof rules.title !== 'string') return { error: 'The title must be text.' };
  rules.title = rules.title.replace(/\s+/g, ' ').trim();
  if ([...rules.title].length > MAX_TITLE) return { error: `The title can have at most ${MAX_TITLE} characters.` };
  if (kind === 'happy_hour') {
    if (!whole(body.fromHour, 0, 23) || !whole(body.toHour, 1, 24) || body.toHour <= body.fromHour) return { error: 'The end of the happy hour must be after its start.' };
    const days = Array.isArray(body.days) ? ALL_DAYS.filter((day) => body.days.includes(day)) : [];
    if (!days.length) return { error: 'Choose at least one day of the week.' };
    const lastDay = body.lastDay || null;
    if (lastDay !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(lastDay) || Number.isNaN(Date.parse(`${lastDay}T00:00:00Z`)) || addDays(lastDay, 0) !== lastDay)) return { error: 'Choose a real date for the last day.' };
    if (lastDay && body.enabled && lastDay < today) return { error: 'The last day is already over. Choose a later day, or leave it empty.' };
    Object.assign(rules, { fromHour: body.fromHour, toHour: body.toHour, days, lastDay });
  }
  return { enabled: body.enabled, rules };
}

const isOpenDay = (rules, day) => rules.days.includes(weekday(day)) && (!rules.lastDay || day <= rules.lastDay);
const inHours = (rules, at) => {
  const hour = Number(at.slice(11, 13));
  return hour >= rules.fromHour && hour < rules.toHour;
};

// The happy hour that is running, or else the next one: { live, startsAt, endsAt } or null.
function nextHappyHour(rules, now) {
  const today = easternDateString(now);
  const at = wall(now);
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const day = addDays(today, ahead);
    if (!isOpenDay(rules, day)) continue;
    const time = (hour) => (hour === 24 ? `${addDays(day, 1)} 00:00:00` : `${day} ${String(hour).padStart(2, '0')}:00:00`);
    const [start, end] = [time(rules.fromHour), time(rules.toHour)];
    if (at < end) return { live: at >= start, startsAt: easternIso(start), endsAt: easternIso(end) };
  }
  return null;
}

// When the last happy hour of all ends: { day, end } (Eastern), or null without a last day.
function lastHappyHour(rules) {
  if (!rules.lastDay) return null;
  for (let back = 0; back < 7; back += 1) {
    const day = addDays(rules.lastDay, -back);
    if (isOpenDay(rules, day)) return { day, end: rules.toHour === 24 ? `${addDays(day, 1)} 00:00:00` : `${day} ${String(rules.toHour).padStart(2, '0')}:00:00` };
  }
  return null;
}

const rulesAt = (run, at) => run.versions.findLast((version) => version.at <= at) || null;
const rulesNow = (run) => run.versions.at(-1);
const inRun = (run, at) => at >= run.from && (!run.to || at < run.to);

// Only where places can run out does it matter who was first, so only there a deposit is checked first.
const givesAtOnce = (run) => run.kind === 'happy_hour' && !rulesNow(run).players;

// The places of the first players bonus belong to a run; those of the happy hour to a day, also
// when it was switched off and on again that day.
const groupKey = (kind, runId, day) => (kind === 'happy_hour' ? `day:${day}` : `run:${runId}`);

// Who gets what. `deposits` are { id, phone, sent, at, status }, oldest first. `awards` are the
// stored rows; only given, waiting and removed ones matter here, they are never decided again.
// `blocked` are players who can get nothing now (see withoutBlocked): phone -> 'locked', 'id' or 'limit'.
// Returns `won` (new or still being checked) and `missed` (with a reason per run).
function decide({ runs, deposits, awards, settledUntil, blocked = new Map() }) {
  const groups = new Map();
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { players: new Map(), places: new Set(), removed: new Set() });
    return groups.get(key);
  };
  const seat = (state, phone, place) => {
    const player = state.players.get(phone) || { count: 0, place };
    player.count += 1;
    state.players.set(phone, player);
    if (player.place) state.places.add(player.place);
    return player.place;
  };
  const fixed = new Set();
  for (const award of awards) {
    if (!['given', 'waiting', 'removed'].includes(award.status)) continue;
    fixed.add(award.transactionId);
    const state = group(groupKey(award.kind, award.runId, award.day));
    if (award.status === 'removed') state.removed.add(award.phone);
    else seat(state, award.phone, award.place);
  }
  const won = [];
  const missed = [];
  for (const deposit of deposits) {
    if (fixed.has(deposit.id)) continue;
    const day = deposit.at.slice(0, 10);
    const fits = [];
    for (const run of runs) {
      if (!inRun(run, deposit.at)) continue;
      const rules = rulesAt(run, deposit.at);
      if (!rules) continue;
      const state = group(groupKey(run.kind, run.id, day));
      const player = state.players.get(deposit.phone);
      const limit = rulesNow(run).players;
      const reason = run.kind === 'happy_hour' && !(isOpenDay(rules, day) && inHours(rules, deposit.at)) ? 'outside_hours'
        : cents(deposit.sent) < cents(rules.minDeposit) ? 'too_small'
          : !isCompleted(deposit.status) ? (/refund/i.test(deposit.status) ? 'refunded' : 'not_completed')
            : state.removed.has(deposit.phone) ? 'removed'
              : player && rules.times && player.count >= rules.times ? 'had_it'
                : blocked.has(deposit.phone) && !(blocked.get(deposit.phone) === 'limit' && skipsLimit(run.kind, rules)) ? blocked.get(deposit.phone)
                : !player && limit && state.players.size >= limit ? 'full'
                  : null;
      if (reason) missed.push({ runId: run.id, deposit, reason, minDeposit: rules.minDeposit });
      else fits.push({ run, rules, state });
    }
    // The bigger one; when they give the same, the one without a clock.
    fits.sort((a, b) => b.rules.points - a.rules.points || KINDS.indexOf(a.run.kind) - KINDS.indexOf(b.run.kind));
    const [best, ...others] = fits;
    for (const { run, rules } of others) missed.push({ runId: run.id, deposit, reason: 'other_promo', minDeposit: rules.minDeposit });
    if (!best) continue;
    let free = 1;
    while (best.state.places.has(free)) free += 1;
    const place = seat(best.state, deposit.phone, free);
    won.push({
      runId: best.run.id, kind: best.run.kind, day, transactionId: deposit.id, phone: deposit.phone, at: deposit.at,
      sent: deposit.sent, points: best.rules.points, place, outsideLimit: skipsLimit(best.run.kind, best.rules),
      status: deposit.at > settledUntil && !givesAtOnce(best.run) ? 'checking' : best.rules.approval ? 'waiting' : 'given',
    });
  }
  return { won, missed };
}

// decide() without the players who cannot have free points now (not loaded enough yet, or a Bronze
// player's month is full), so their places go to the next in line. Only possible winners are
// looked up. While a deposit still counts they are looked at again, and can win after all.
async function withoutBlocked(conn, gameRoomId, input) {
  const blocked = new Map();
  const checked = new Set();
  for (;;) {
    const result = decide({ ...input, blocked });
    const fresh = [...new Set(result.won.map((award) => award.phone))].filter((phone) => !checked.has(phone));
    if (!fresh.length) return result;
    for (const phone of fresh) {
      checked.add(phone);
      const bonus = await bonusStatus(conn, phone, gameRoomId);
      if (!allowed(bonus, 1)) blocked.set(phone, heldBy(bonus));
    }
  }
}

// ---------- Reading ----------

const readRun = (row) => ({ id: Number(row.id), kind: row.kind, from: row.started_at, to: row.ended_at || null, versions: parseJson(row.versions), startedBy: row.started_by || '', endedBy: row.ended_by || '' });
const RUN_SQL = `SELECT id, kind, versions, started_by, ended_by, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
  DATE_FORMAT(ended_at, '%Y-%m-%d %H:%i:%s') AS ended_at FROM promo_runs`;
const AWARD_SQL = `SELECT id, run_id AS runId, kind, DATE_FORMAT(promo_day, '%Y-%m-%d') AS day, transaction_id AS transactionId, phone,
  DATE_FORMAT(deposited_at, '%Y-%m-%d %H:%i:%s') AS at, deposit, points, place, status, decided_by AS decidedBy, outside_limit = 1 AS outsideLimit FROM promo_awards`;

async function getPromo(conn, gameRoomId, kind) {
  const [[row]] = await conn.query('SELECT enabled, rules, run_id, updated_by FROM promo_settings WHERE game_room_id = ? AND kind = ?', [gameRoomId, kind]);
  // `removed`: staff took it off their list. It is kept with the rules, so saving it again brings it back.
  const { removed = false, ...rules } = row ? parseJson(row.rules) : {};
  return {
    kind,
    removed,
    enabled: Boolean(Number(row?.enabled)),
    rules: { ...DEFAULTS[kind], ...rules },
    runId: row?.run_id ? Number(row.run_id) : null,
    updatedBy: row?.updated_by || '',
  };
}

const getPromos = (conn, gameRoomId) => Promise.all(KINDS.map((kind) => getPromo(conn, gameRoomId, kind)));

// Deposits of approved players with an app login, sent to the room from `from` on (Eastern).
async function readDeposits(conn, gameRoomId, from, to = null) {
  const [rows] = await conn.query(
    `SELECT t.transaction_id AS id, t.phone, a.name, COALESCE(t.amount_before_fees, t.transaction_amount) AS sent, t.transaction_status AS status,
            DATE_FORMAT(t.transaction_datetime, '%Y-%m-%d %H:%i:%s') AS at
     FROM transactions t
     JOIN applications a ON a.phone = t.phone AND a.game_room_id = t.game_room_id AND a.status = 'approved'
     JOIN customers c ON c.phone = t.phone
     WHERE t.game_room_id = ? AND t.transaction_type = 'send' AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL
       AND t.transaction_datetime >= ?${to ? ' AND t.transaction_datetime < ?' : ''}
     ORDER BY t.transaction_datetime, t.transaction_id`,
    to ? [gameRoomId, from, to] : [gameRoomId, from],
  );
  return rows.map((row) => ({ ...row, id: String(row.id), sent: Number(row.sent) }));
}

// ---------- The timed check ----------

async function notifyPlayer(conn, gameRoomId, phone, { title, message, type, key }) {
  await createNotification({
    connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, title, message, type,
    eventKey: key, actionUrl: '/customer/game-credit', metadata: { kind: 'promo', actionLabel: 'Claim game credit' },
  });
}

const tellWinner = (conn, gameRoomId, award, now) => notifyPlayer(conn, gameRoomId, award.phone, {
  title: `You got ${Number(award.points).toLocaleString('en-US')} points 🎉`, type: 'success', key: `promo:${award.id}:given:${now.getTime()}`,
  message: award.kind === 'login_bonus' ? `${NAMES.login_bonus}: thank you for logging in.`
    : `${NAMES[award.kind]}: your deposit of $${Number(award.deposit).toLocaleString('en-US')} earned ${Number(award.points).toLocaleString('en-US')} points.`,
});

const tellTakenBack = (conn, gameRoomId, award, now, why) => notifyPlayer(conn, gameRoomId, award.phone, {
  title: 'Promo points taken back', type: 'warning', key: `promo:${award.id}:back:${now.getTime()}`,
  message: `${NAMES[award.kind]}: ${why}, so ${Number(award.points).toLocaleString('en-US')} points were taken back.`,
});

// Supervisors hear each thing once (the event key may exist only once per supervisor).
async function tellSupervisorsOnce(conn, gameRoomId, notice) {
  const [[told]] = await conn.query("SELECT 1 AS found FROM notifications WHERE game_room_id = ? AND recipient_role = 'supervisor' AND event_key = ? LIMIT 1", [gameRoomId, notice.eventKey]);
  if (!told) await notifySupervisors({ connection: conn, gameRoomId, ...notice });
}

// One room at a time, whoever asks: the timed check and the supervisors' buttons share this lock.
async function withRoomLock(gameRoomId, seconds, work) {
  const conn = await db.getConnection();
  const lockName = `${process.env.DB_NAME || 'p4p'}:promos:${gameRoomId}`.slice(-64);
  let locked = false;
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, seconds]);
    locked = Boolean(Number(lock?.acquired));
    if (!locked) return undefined;
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    conn.release();
  }
}

async function endRun(conn, gameRoomId, promo, at, by) {
  await conn.query('UPDATE promo_runs SET ended_at = GREATEST(started_at, ?), ended_by = ? WHERE id = ? AND game_room_id = ? AND ended_at IS NULL', [at, by, promo.runId, gameRoomId]);
  await conn.query('UPDATE promo_settings SET enabled = 0 WHERE game_room_id = ? AND kind = ?', [gameRoomId, promo.kind]);
}

// A promo that came to its own end less than a day ago: { run, rules, day, until }, or null. One
// that a supervisor stopped early, or removed from their list, just disappears.
async function endedPromo(conn, gameRoomId, promo, now) {
  if (!promo.runId || promo.removed) return null;
  const [[row]] = await conn.query(`${RUN_SQL} WHERE id = ? AND game_room_id = ?`, [promo.runId, gameRoomId]);
  if (!row) return null;
  const run = readRun(row);
  const rules = rulesNow(run);
  let end = run.to;
  let day = null;
  if (promo.kind === 'happy_hour') {
    const last = lastHappyHour(rules);
    // Not over yet, stopped before its end, or switched on after it.
    if (!last || wall(now) < last.end || (run.to && run.to < last.end) || run.from >= last.end) return null;
    ({ day, end } = last);
  } else {
    if (!run.to) return null;
    if (run.endedBy !== ENDED_FULL) {
      const [[{ taken }]] = await conn.query("SELECT COUNT(DISTINCT phone) AS taken FROM promo_awards WHERE run_id = ? AND status IN ('given', 'waiting')", [run.id]);
      if (Number(taken) < rules.players) return null;
    }
  }
  const until = new Date(new Date(easternIso(end)).getTime() + ENDED_HOURS * 3600000);
  return now < until ? { run, rules, day, until: until.toISOString() } : null;
}

// Whether players of the room still see that a promo has ended.
async function hasEndedPromo(conn, gameRoomId, now = new Date()) {
  for (const promo of await getPromos(conn, gameRoomId)) if (await endedPromo(conn, gameRoomId, promo, now)) return true;
  return false;
}

// Points of deposits that were refunded or removed since.
async function takeBackRefunds(conn, gameRoomId, now) {
  const [rows] = await conn.query(
    `${AWARD_SQL} WHERE game_room_id = ? AND status IN ('given', 'waiting') AND kind <> 'login_bonus' AND deposited_at >= ?
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.game_room_id = promo_awards.game_room_id AND t.transaction_id = promo_awards.transaction_id
         AND t.phone = promo_awards.phone AND LOWER(TRIM(t.transaction_status)) = 'completed')`,
    [gameRoomId, wall(minutesBefore(now, TAKE_BACK_DAYS * 1440))],
  );
  for (const award of rows) {
    await conn.query("UPDATE promo_awards SET status = 'lost', place = NULL WHERE id = ?", [award.id]);
    if (award.status === 'given') await tellTakenBack(conn, gameRoomId, award, now, 'your deposit was refunded');
  }
  return rows.length;
}

// Whether every place of a run is taken. When a player can win once, nothing more can happen then:
// it switches itself off. Otherwise the winners can still earn more.
async function finishWhenFull(conn, gameRoomId, run, now) {
  const { players: limit, times } = rulesNow(run);
  const [[{ taken }]] = await conn.query("SELECT COUNT(DISTINCT phone) AS taken FROM promo_awards WHERE run_id = ? AND status IN ('given', 'waiting')", [run.id]);
  if (Number(taken) < limit) return false;
  const finished = times === 1;
  if (finished) await endRun(conn, gameRoomId, { kind: run.kind, runId: run.id }, wall(now), ENDED_FULL);
  const places = limit === 1 ? 'The only spot is taken' : `All ${limit.toLocaleString('en-US')} spots are taken`;
  await tellSupervisorsOnce(conn, gameRoomId, {
    title: finished ? `${NAMES[run.kind]} is finished` : places,
    message: finished ? `${places}, so it switched itself off.` : `${NAMES[run.kind]} is full. It stays on, because winners can earn more. Switch it off when you are done with it.`,
    eventKey: finished ? `promo-done:${run.id}` : `promo-full:${run.id}:${limit}`, actionUrl: `/supervisor/promos?winners=${run.id}`, metadata: { kind: 'promo', actionLabel: 'See winners' },
  });
  return true;
}

// ---------- Login bonus ----------

// One award per player and room, ever: its id is the player's, and no id can be used twice.
const loginAwardId = (phone) => `login:${phone}`;
async function hadLoginBonus(conn, gameRoomId, phone) {
  const [[row]] = await conn.query('SELECT 1 AS found FROM promo_awards WHERE game_room_id = ? AND transaction_id = ?', [gameRoomId, loginAwardId(phone)]);
  return Boolean(row);
}

// Gives the login bonus to a player who has the app open, if it is on and there is a place left.
// Returns why the $25 rules hold it back ('locked', 'id' or 'limit'), else null. They take no place then,
// and get it when they are allowed to while there still is one.
async function giveLoginBonus(gameRoomId, phone, now = new Date()) {
  const on = await getPromo(db, gameRoomId, 'login_bonus');
  if (!on.enabled || await hadLoginBonus(db, gameRoomId, phone)) return null;
  const [[member]] = await db.query("SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ? AND status = 'approved'", [phone, gameRoomId]);
  if (!member) return null;
  const bonus = await bonusStatus(db, phone, gameRoomId);
  if (!allowed(bonus, 1, on.rules.noLimit)) return heldBy(bonus, on.rules.noLimit);
  // Busy: the app asks again within a minute.
  await withRoomLock(gameRoomId, 2, async (conn) => {
    const promo = await getPromo(conn, gameRoomId, 'login_bonus');
    if (!promo.enabled || await hadLoginBonus(conn, gameRoomId, phone)) return;
    const [[row]] = await conn.query(`${RUN_SQL} WHERE id = ?`, [promo.runId]);
    const run = readRun(row);
    if (await finishWhenFull(conn, gameRoomId, run, now)) return;
    const points = allowed(await bonusStatus(conn, phone, gameRoomId), promo.rules.points, promo.rules.noLimit);
    if (!points) return;
    const [holders] = await conn.query("SELECT place FROM promo_awards WHERE run_id = ? AND place IS NOT NULL", [run.id]);
    const used = new Set(holders.map((holder) => holder.place));
    let place = 1;
    while (used.has(place)) place += 1;
    const at = wall(now);
    const [saved] = await conn.query(
      `INSERT INTO promo_awards (game_room_id, run_id, kind, promo_day, transaction_id, phone, deposited_at, deposit, points, place, status, outside_limit)
       VALUES (?, ?, 'login_bonus', ?, ?, ?, ?, 0, ?, ?, 'given', ?)`,
      [gameRoomId, run.id, at.slice(0, 10), loginAwardId(phone), phone, at, points, place, promo.rules.noLimit],
    );
    await tellWinner(conn, gameRoomId, { id: saved.insertId, kind: 'login_bonus', phone, points, deposit: 0 }, now);
    await finishWhenFull(conn, gameRoomId, run, now);
  });
  return null;
}

async function processRoom(conn, gameRoomId, now) {
  const totals = { given: 0, waiting: 0, checking: 0, takenBack: await takeBackRefunds(conn, gameRoomId, now) };
  const featureOn = await isFeatureOn(gameRoomId, 'promos', conn);
  const today = easternDateString(now);
  for (const promo of (await getPromos(conn, gameRoomId)).filter((item) => item.enabled)) {
    if (!featureOn) await endRun(conn, gameRoomId, promo, wall(now), 'Promos switched off for this game room');
    else if (promo.rules.lastDay && promo.rules.lastDay < today) {
      await endRun(conn, gameRoomId, promo, `${addDays(promo.rules.lastDay, 1)} 00:00:00`, 'Last day reached');
      await tellSupervisorsOnce(conn, gameRoomId, {
        title: 'Happy hour is finished', message: 'Its last day is over, so it switched itself off.',
        eventKey: `promo-done:${promo.runId}`, actionUrl: `/supervisor/promos?winners=${promo.runId}`, metadata: { kind: 'promo', actionLabel: 'See winners' },
      });
    }
  }

  const lateFrom = wall(minutesBefore(now, LATE_HOURS * 60));
  const [runRows] = await conn.query(`${RUN_SQL} WHERE game_room_id = ? AND (ended_at IS NULL OR ended_at >= ?) ORDER BY id`, [gameRoomId, lateFrom]);
  const allRuns = runRows.map(readRun);
  // Full already when staff lowered the number of players.
  for (const run of allRuns) if (run.kind === 'login_bonus' && !run.to) await finishWhenFull(conn, gameRoomId, run, now);
  const runs = allRuns.filter((run) => run.kind !== 'login_bonus');
  // The first players bonus looks at its whole run, so a place that comes free goes to the next
  // in line. The happy hour is decided within the day.
  const from = runs.map((run) => (run.kind === 'first_players' || run.from > lateFrom ? run.from : lateFrom)).sort()[0] || wall(now);
  // Everything already decided for the deposits below, by either promo, so none is paid twice.
  const [stored] = await conn.query(
    `${AWARD_SQL} WHERE game_room_id = ? AND (status = 'checking' OR deposited_at >= ? OR (kind = 'happy_hour' AND promo_day >= ?))`,
    [gameRoomId, from, lateFrom.slice(0, 10)],
  );
  if (!runs.length && !stored.length) return totals;
  const deposits = runs.length ? await readDeposits(conn, gameRoomId, from) : [];
  const { won } = await withoutBlocked(conn, gameRoomId, {
    runs: runs.map((run) => (run.kind === 'happy_hour' && run.from < lateFrom ? { ...run, from: lateFrom } : run)),
    deposits, awards: stored, settledUntil: wall(minutesBefore(now, SETTLE_MINUTES)),
  });

  const storedById = new Map(stored.map((award) => [award.transactionId, award]));
  const askFor = new Map();
  for (const award of won) {
    // No more than what is left of a Bronze player's month, unless the promo skips that limit; two awards at once count together.
    if (award.status === 'given') award.points = allowed(await bonusStatus(conn, award.phone, gameRoomId), award.points, award.outsideLimit);
    if (!award.points) continue;
    totals[award.status] += 1;
    const old = storedById.get(award.transactionId);
    storedById.delete(award.transactionId);
    if (old && old.status === award.status && Number(old.runId) === award.runId && old.place === award.place && Number(old.points) === award.points && cents(old.deposit) === cents(award.sent)) continue;
    const [saved] = await conn.query(
      `INSERT INTO promo_awards (game_room_id, run_id, kind, promo_day, transaction_id, phone, deposited_at, deposit, points, place, status, outside_limit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), run_id = VALUES(run_id), kind = VALUES(kind), promo_day = VALUES(promo_day), phone = VALUES(phone),
         deposited_at = VALUES(deposited_at), deposit = VALUES(deposit), points = VALUES(points), place = VALUES(place), status = VALUES(status), outside_limit = VALUES(outside_limit), decided_by = NULL`,
      [gameRoomId, award.runId, award.kind, award.day, award.transactionId, award.phone, award.at, award.sent, award.points, award.place, award.status, award.outsideLimit],
    );
    if (award.status === 'given') await tellWinner(conn, gameRoomId, { ...award, id: saved.insertId, deposit: award.sent }, now);
    if (award.status === 'waiting') askFor.set(award.runId, award.kind);
  }
  const gone = [...storedById.values()].filter((award) => award.status === 'checking').map((award) => award.id);
  if (gone.length) await conn.query("DELETE FROM promo_awards WHERE id IN (?) AND status = 'checking'", [gone]);

  // At most one reminder per promo and day: a list of 300 must not send 300 notices.
  for (const [runId, kind] of askFor) {
    await tellSupervisorsOnce(conn, gameRoomId, {
      title: 'Promo points need approval', message: `${NAMES[kind]}: players are waiting for their points.`,
      eventKey: `promo-approve:${runId}:${today}`, actionUrl: `/supervisor/promos?winners=${runId}`, metadata: { kind: 'promo', actionLabel: 'See winners' },
    });
  }
  for (const run of runs) if (run.kind === 'first_players' && !run.to) await finishWhenFull(conn, gameRoomId, run, now);
  return totals;
}

async function processPromos({ now = new Date() } = {}) {
  const [rooms] = await db.query('SELECT DISTINCT game_room_id AS id FROM promo_runs');
  const totals = { given: 0, waiting: 0, checking: 0, takenBack: 0 };
  for (const room of rooms) {
    try {
      const done = await withRoomLock(room.id, 0, (conn) => processRoom(conn, room.id, now));
      for (const key of Object.keys(done || {})) totals[key] += done[key];
    } catch (error) {
      // One room's problem must not hold up the others.
      console.error(`promos of room ${room.id} failed:`, error);
    }
  }
  return totals;
}

function startPromoJobs() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await processPromos().catch((error) => console.error('promo job failed:', error));
    running = false;
  };
  run();
  setInterval(run, JOB_SECONDS * 1000).unref();
}

// ---------- What people see ----------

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
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const busy = (res) => refuse(res, 503, 'BUSY', 'The winners are being checked right now. Please try again in a moment.');

const groupSql = (kind) => (kind === 'happy_hour' ? "kind = 'happy_hour' AND promo_day = ?" : 'run_id = ?');

async function placesTaken(conn, gameRoomId, promo, today) {
  const [[row]] = await conn.query(
    `SELECT COUNT(DISTINCT phone) AS taken FROM promo_awards WHERE game_room_id = ? AND ${groupSql(promo.kind)} AND status IN ('given', 'waiting', 'checking')`,
    [gameRoomId, promo.kind === 'happy_hour' ? today : promo.runId],
  );
  return Number(row.taken);
}

// The promos that are on, for the player's home page and Promos page, and for a day the ones that
// have ended (`ended`). Nothing while all are off.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const now = new Date();
    const today = easternDateString(now);
    // Never a reason to show no promos at all.
    const held = await giveLoginBonus(gameRoomId, req.customerPhone, now).catch((error) => { console.error('login bonus failed:', error); return null; });
    const promos = [];
    const pictures = await promoPictures(gameRoomId);
    for (const promo of await getPromos(db, gameRoomId)) {
      const { rules, kind } = promo;
      const next = promo.enabled && kind === 'happy_hour' ? nextHappyHour(rules, now) : null;
      const ended = next || (promo.enabled && kind !== 'happy_hour') ? null : await endedPromo(db, gameRoomId, promo, now);
      if (!ended && (!promo.enabled || (kind === 'happy_hour' && !next))) continue;
      const [mine] = await db.query(
        `${AWARD_SQL} WHERE game_room_id = ? AND phone = ? AND ${groupSql(kind)} AND status IN ('given', 'waiting', 'checking') ORDER BY deposited_at, id`,
        [gameRoomId, req.customerPhone, kind === 'happy_hour' ? ended?.day || today : promo.runId],
      );
      // Got it in an earlier run, or staff took it back: nothing to win here.
      if (kind === 'login_bonus' && !mine.length && await hadLoginBonus(db, gameRoomId, req.customerPhone)) continue;
      if (ended) {
        promos.push({ kind, ended: true, today: ended.day === today, players: ended.rules.players, mine: mine.map((award) => ({ status: award.status, points: Number(award.points) })) });
        continue;
      }
      promos.push({
        kind, picture: pictures[kind] || null, title: rules.title, players: rules.players, minDeposit: rules.minDeposit, points: rules.points, times: rules.times, noLimit: rules.noLimit,
        placesLeft: rules.players ? Math.max(0, rules.players - await placesTaken(db, gameRoomId, promo, today)) : null,
        ...(next ? { fromHour: rules.fromHour, toHour: rules.toHour, days: rules.days, lastDay: rules.lastDay, ...next } : {}),
        ...(kind === 'login_bonus' && held ? { held } : {}),
        mine: mine.map((award) => ({ status: award.status, points: Number(award.points), deposit: Number(award.deposit), at: easternIso(award.at) })),
      });
    }
    // Loaded here, not at the top: it needs referrals.js, which starts from the same features file.
    const championship = await require('./championship').contestCard(db, gameRoomId);
    return res.json({ success: true, promos, championship, pointsPerDollar: (await loadConfig(db, gameRoomId)).pointsPerDollar });
  } catch (error) {
    return serverError(res, 'load promos', error);
  }
});

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const today = easternDateString();
    const [[runRows], [totals], { pointsPerDollar }, promos, pictures] = await Promise.all([
      db.query(`${RUN_SQL} WHERE game_room_id = ? ORDER BY id DESC LIMIT 40`, [gameRoomId]),
      db.query(
        `SELECT run_id, COUNT(DISTINCT CASE WHEN status IN ('given', 'waiting', 'checking') THEN phone END) AS players,
                COALESCE(SUM(CASE WHEN status = 'given' THEN points ELSE 0 END), 0) AS points, COALESCE(SUM(status = 'waiting'), 0) AS waiting
         FROM promo_awards WHERE game_room_id = ? GROUP BY run_id`,
        [gameRoomId],
      ),
      loadConfig(db, gameRoomId),
      getPromos(db, gameRoomId),
      promoPictures(gameRoomId),
    ]);
    const totalOf = new Map(totals.map((row) => [Number(row.run_id), row]));
    const runs = runRows.map(readRun).map((run) => ({
      id: run.id, kind: run.kind, startedAt: easternIso(run.from), endedAt: easternIso(run.to), startedBy: run.startedBy, endedBy: run.endedBy,
      players: Number(totalOf.get(run.id)?.players || 0), points: Number(totalOf.get(run.id)?.points || 0), waiting: Number(totalOf.get(run.id)?.waiting || 0),
    }));
    for (const promo of promos) {
      promo.picture = pictures[promo.kind] || null;
      promo.taken = promo.enabled ? await placesTaken(db, gameRoomId, promo, today) : 0;
      if (promo.enabled && promo.kind === 'happy_hour') promo.next = nextHappyHour(promo.rules, new Date());
      if (!promo.enabled || (promo.kind === 'happy_hour' && !promo.next)) promo.endedUntil = (await endedPromo(db, gameRoomId, promo, new Date()))?.until || null;
    }
    return res.json({ success: true, promos, runs, pointsPerDollar, today });
  } catch (error) {
    return serverError(res, 'load promo settings', error);
  }
});

router.put('/:kind', requireSupervisorAuth, requireMaster, express.json({ limit: '4kb' }), async (req, res, next) => {
  const { kind } = req.params;
  if (!KINDS.includes(kind)) return next();
  const { enabled, rules, error: problem } = readSettings(kind, req.body);
  if (problem) return refuse(res, 400, 'VALIDATION_ERROR', problem);
  const gameRoomId = requestRoomId(req);
  const actor = actorName(req);
  try {
    const saved = await withRoomLock(gameRoomId, 5, async (conn) => {
      const before = await getPromo(conn, gameRoomId, kind);
      const at = wall(new Date());
      let { runId } = before;
      if (enabled && !before.enabled) {
        const [run] = await conn.query('INSERT INTO promo_runs (game_room_id, kind, started_at, started_by, versions) VALUES (?, ?, ?, ?, ?)', [gameRoomId, kind, at, actor, JSON.stringify([{ at, ...rules }])]);
        runId = run.insertId;
      } else if (enabled && JSON.stringify(before.rules) !== JSON.stringify(rules)) {
        const [[row]] = await conn.query('SELECT versions FROM promo_runs WHERE id = ? FOR UPDATE', [runId]);
        await conn.query('UPDATE promo_runs SET versions = ? WHERE id = ?', [JSON.stringify([...parseJson(row.versions), { at, ...rules }]), runId]);
      }
      await conn.query(
        `INSERT INTO promo_settings (game_room_id, kind, enabled, rules, run_id, updated_by) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), rules = VALUES(rules), run_id = VALUES(run_id), updated_by = VALUES(updated_by)`,
        [gameRoomId, kind, enabled ? 1 : 0, JSON.stringify(rules), runId, actor],
      );
      if (before.enabled && !enabled) await endRun(conn, gameRoomId, before, at, actor);
      await writeAuditLog(req.user, before.enabled === enabled ? 'promo_updated' : enabled ? 'promo_started' : 'promo_stopped', 'settings', kind, {
        promo: NAMES[kind], before: { enabled: before.enabled, ...before.rules }, after: { enabled, ...rules },
      }, conn);
      return getPromo(conn, gameRoomId, kind);
    });
    return saved ? res.json({ success: true, promo: saved }) : busy(res);
  } catch (error) {
    return serverError(res, 'save promo', error);
  }
});

// Who won in one run (for a happy hour: on one day), and who did not and why.
// Takes a promo off the staff's list; it must be switched off first. Its winners and its settings stay.
router.post('/:kind/remove', requireSupervisorAuth, requireMaster, async (req, res, next) => {
  const { kind } = req.params;
  if (!KINDS.includes(kind)) return next();
  const gameRoomId = requestRoomId(req);
  const actor = actorName(req);
  try {
    const done = await withRoomLock(gameRoomId, 5, async (conn) => {
      const before = await getPromo(conn, gameRoomId, kind);
      if (before.removed) return true;
      if (before.enabled) return 'on';
      await conn.query(
        `INSERT INTO promo_settings (game_room_id, kind, enabled, rules, run_id, updated_by) VALUES (?, ?, 0, ?, ?, ?)
         ON DUPLICATE KEY UPDATE enabled = 0, rules = VALUES(rules), updated_by = VALUES(updated_by)`,
        [gameRoomId, kind, JSON.stringify({ ...before.rules, removed: true }), before.runId, actor],
      );
      await writeAuditLog(req.user, 'promo_removed', 'settings', kind, { promo: NAMES[kind] }, conn);
      return true;
    });
    if (done === 'on') return refuse(res, 409, 'STILL_ON', 'Switch the promo off first. Only a hidden promo can be removed.');
    return done ? res.json({ success: true }) : busy(res);
  } catch (error) {
    return serverError(res, 'remove promo', error);
  }
});

router.get('/runs/:id', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [[row]] = await db.query(`${RUN_SQL} WHERE id = ? AND game_room_id = ?`, [Number(req.params.id) || 0, gameRoomId]);
    if (!row) return refuse(res, 404, 'NOT_FOUND', 'Promo not found.');
    const run = readRun(row);
    const now = new Date();
    const daily = run.kind === 'happy_hour';
    let day = null;
    let days = [];
    if (daily) {
      const lastDay = run.to && run.to < wall(now) ? wall(new Date(new Date(easternIso(run.to)).getTime() - 1000)).slice(0, 10) : easternDateString(now);
      for (let date = lastDay; date >= run.from.slice(0, 10) && days.length < 60; date = addDays(date, -1)) {
        if (run.versions.some((version) => version.at.slice(0, 10) <= date && isOpenDay(version, date))) days.push(date);
      }
      if (!days.length) days = [lastDay];
      day = days.includes(req.query.day) ? req.query.day : days[0];
    }
    // Also the hour before it started, for a player who was just too early.
    const from = day ? `${day} 00:00:00` : wall(minutesBefore(new Date(easternIso(run.from)), MISSED_BEFORE_MINUTES));
    const to = day ? `${addDays(day, 1)} 00:00:00` : run.to;
    // The login bonus has no deposits: only its own winners.
    const login = run.kind === 'login_bonus';
    const [awards] = await db.query(
      `SELECT list.*, a.name FROM (${AWARD_SQL} WHERE game_room_id = ? AND ${login ? 'run_id = ?' : `deposited_at >= ?${to ? ' AND deposited_at < ?' : ''}`}) list
       LEFT JOIN applications a ON a.phone = list.phone AND a.game_room_id = ?
       ORDER BY list.place IS NULL, list.place, list.at, list.id`,
      login ? [gameRoomId, run.id, gameRoomId] : to ? [gameRoomId, from, to, gameRoomId] : [gameRoomId, from, gameRoomId],
    );
    const own = awards.filter((award) => Number(award.runId) === run.id);
    const deposits = login ? [] : await readDeposits(db, gameRoomId, from, to);
    const { missed, won } = await withoutBlocked(db, gameRoomId, { runs: [run], deposits, awards: own, settledUntil: wall(minutesBefore(now, SETTLE_MINUTES)) });
    const otherPromo = new Set(awards.filter((award) => Number(award.runId) !== run.id && award.status !== 'lost').map((award) => award.transactionId));
    const settled = new Set(own.map((award) => award.transactionId));
    const holders = new Set(own.filter((award) => ['given', 'waiting', 'checking'].includes(award.status)).map((award) => award.phone));
    const reasons = new Map(missed.map((item) => [item.deposit.id, item]));
    const early = deposits.filter((deposit) => deposit.at < run.from).map((deposit) => ({ deposit, reason: 'too_early' }));
    const notYet = won.filter((award) => !settled.has(award.transactionId)).map((award) => ({ deposit: deposits.find((item) => item.id === award.transactionId), reason: now - new Date(easternIso(award.at)) > LATE_HOURS * 3600000 ? 'too_late' : 'new' }));
    // One line per player who got nothing: the deposit that came closest.
    const closest = new Map();
    for (const { deposit, reason, minDeposit } of [...early, ...reasons.values(), ...notYet]) {
      if (reason === 'had_it' || holders.has(deposit.phone) || own.some((award) => award.transactionId === deposit.id && award.status === 'removed')) continue;
      const row = { name: deposit.name || 'Player', phone: deposit.phone, deposit: deposit.sent, at: easternIso(deposit.at), minDeposit, reason: otherPromo.has(deposit.id) ? 'other_promo' : reason };
      const old = closest.get(deposit.phone);
      const rank = REASON_ORDER.indexOf(row.reason) - REASON_ORDER.indexOf(old?.reason);
      if (!old || rank < 0 || (rank === 0 && row.reason === 'too_small' && row.deposit > old.deposit)) closest.set(deposit.phone, row);
    }
    const missedPlayers = [...closest.values()].sort((a, b) => REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason) || Date.parse(a.at) - Date.parse(b.at));
    const list = (award) => ({
      id: Number(award.id), place: daily && !rulesNow(run).players ? null : award.place, name: award.name || 'Player', phone: award.phone, deposit: Number(award.deposit), at: easternIso(award.at),
      points: Number(award.points), status: award.status, decidedBy: award.decidedBy || '',
    });
    return res.json({
      success: true,
      run: { id: run.id, kind: run.kind, startedAt: easternIso(run.from), endedAt: easternIso(run.to), rules: rulesNow(run), day, days },
      pointsPerDollar: (await loadConfig(db, gameRoomId)).pointsPerDollar,
      winners: own.filter((award) => ['given', 'waiting', 'checking'].includes(award.status)).slice(0, 5000).map(list),
      removed: own.filter((award) => award.status === 'removed').map(list),
      missedTotal: missedPlayers.length,
      missed: missedPlayers.slice(0, LIST_LIMIT),
    });
  } catch (error) {
    return serverError(res, 'load promo winners', error);
  }
});

// Approve everyone who is waiting in a run (for a happy hour: on that day).
router.post('/runs/:id/approve', requireSupervisorAuth, requireMaster, express.json({ limit: '1kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const now = new Date();
  try {
    const approved = await withRoomLock(gameRoomId, 5, async (conn) => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.day || '') ? req.body.day : null;
      const [waiting] = await conn.query(
        `${AWARD_SQL} WHERE run_id = ? AND game_room_id = ? AND status = 'waiting'${day ? ' AND promo_day = ?' : ''} FOR UPDATE`,
        day ? [Number(req.params.id) || 0, gameRoomId, day] : [Number(req.params.id) || 0, gameRoomId],
      );
      // One by one, so a player's awards count together; who can have nothing now keeps waiting.
      const rows = [];
      for (const award of waiting) {
        award.points = allowed(await bonusStatus(conn, award.phone, gameRoomId), Number(award.points), Boolean(award.outsideLimit));
        if (!award.points) continue;
        await conn.query("UPDATE promo_awards SET status = 'given', points = ?, decided_by = ? WHERE id = ? AND status = 'waiting'", [award.points, actorName(req), award.id]);
        await tellWinner(conn, gameRoomId, award, now);
        rows.push(award);
      }
      if (!rows.length) return 0;
      await writeAuditLog(req.user, 'promo_points_approved', 'settings', rows[0].kind, { promo: NAMES[rows[0].kind], players: new Set(rows.map((award) => award.phone)).size, points: rows.reduce((sum, award) => sum + Number(award.points), 0) }, conn);
      return rows.length;
    });
    return approved === undefined ? busy(res) : res.json({ success: true, approved });
  } catch (error) {
    return serverError(res, 'approve promo points', error);
  }
});

// approve: a waiting one is given. remove: the points go, and the place comes free. restore:
// undoes a removal while there is still a place.
router.post('/awards/:id/:action', requireSupervisorAuth, requireMaster, async (req, res, next) => {
  const { action } = req.params;
  if (!['approve', 'remove', 'restore'].includes(action)) return next();
  const gameRoomId = requestRoomId(req);
  const now = new Date();
  try {
    const problem = await withRoomLock(gameRoomId, 5, async (conn) => {
      const [[award]] = await conn.query(`${AWARD_SQL} WHERE id = ? AND game_room_id = ? FOR UPDATE`, [Number(req.params.id) || 0, gameRoomId]);
      if (!award) return [404, 'NOT_FOUND', 'Winner not found.'];
      const from = { approve: ['waiting'], remove: ['given', 'waiting'], restore: ['removed'] }[action];
      if (!from.includes(award.status)) return [409, 'ALREADY_CHANGED', 'This was already changed. Reload the page.'];
      let { place } = award;
      if (action === 'remove') place = null;
      if (action === 'restore') {
        const [[deposit]] = await conn.query('SELECT transaction_status AS status FROM transactions WHERE game_room_id = ? AND transaction_id = ? AND phone = ?', [gameRoomId, award.transactionId, award.phone]);
        if (award.kind !== 'login_bonus' && !isCompleted(deposit?.status)) return [409, 'REFUNDED', 'This deposit was refunded, so its points cannot be given back.'];
        const [holders] = await conn.query(
          `SELECT phone, place FROM promo_awards WHERE game_room_id = ? AND ${groupSql(award.kind)} AND status IN ('given', 'waiting', 'checking')`,
          [gameRoomId, award.kind === 'happy_hour' ? award.day : award.runId],
        );
        const [[runRow]] = await conn.query(`${RUN_SQL} WHERE id = ?`, [award.runId]);
        const limit = rulesNow(readRun(runRow)).players;
        const mine = holders.find((holder) => holder.phone === award.phone);
        if (!mine && limit && new Set(holders.map((holder) => holder.phone)).size >= limit) return [409, 'FULL', 'All spots are taken now, so this one cannot be given back.'];
        const used = new Set(holders.map((holder) => holder.place));
        place = mine?.place || 1;
        while (!mine && used.has(place)) place += 1;
      }
      if (action !== 'remove') {
        const bonus = await bonusStatus(conn, award.phone, gameRoomId);
        const blocked = staffRefusal(bonus, 'This player', Boolean(award.outsideLimit));
        if (blocked) return [409, blocked.code, blocked.message];
        award.points = allowed(bonus, Number(award.points), Boolean(award.outsideLimit));
      }
      await conn.query('UPDATE promo_awards SET status = ?, place = ?, points = ?, decided_by = ? WHERE id = ?', [action === 'remove' ? 'removed' : 'given', place, award.points, actorName(req), award.id]);
      if (action !== 'remove') await tellWinner(conn, gameRoomId, award, now);
      else if (award.status === 'given') await tellTakenBack(conn, gameRoomId, award, now, `our team checked this ${award.kind === 'login_bonus' ? 'bonus' : 'deposit'}`);
      await writeAuditLog(req.user, `promo_winner_${{ approve: 'approved', remove: 'removed', restore: 'restored' }[action]}`, 'customer', award.phone, { promo: NAMES[award.kind], points: Number(award.points) }, conn);
      return null;
    });
    if (problem === undefined) return busy(res);
    return problem ? refuse(res, ...problem) : res.json({ success: true });
  } catch (error) {
    return serverError(res, `${action} promo winner`, error);
  }
});

module.exports = { router, KINDS, NAMES, DEFAULTS, readSettings, nextHappyHour, lastHappyHour, hasEndedPromo, giveLoginBonus, decide, processPromos, startPromoJobs };

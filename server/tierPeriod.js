// Damian's rolling 30 days (2026-12-30). Each player has their own periods of 30 days, US Eastern:
//  - The first deposit starts one. Deposits add up, and the moment the total reaches a higher
//    tier the player has it, with 30 new days from that day.
//  - A tier is never lost before its days are over. What was deposited since they began decides
//    the tier of the next 30 days: the same one, or a lower one.
//  - A deposit counts for one period only: the total starts again from $0 with each new period.
//    Climbing is the one exception: $500 and later $500 more is $1,000.
//  - Who earned nothing above Bronze starts again with their next deposit.
//
// Supervisors can change the number of days. tier_period_lengths keeps every change with its
// time, and a period has the length that was set when it started: a player keeps the end date
// they were shown, and old deposits are always counted the same way.
//
// customer_usage holds the period a player is in: reward_tier, period_from (Eastern clock time),
// period_ends (its last day), period_volume (the total that climbs, counted since counting_from)
// and period_renew (deposited since the period began, which decides the next one). A player's own
// deposits bring it up to date (refreshPlayerRewards); the timed check here ends the periods that
// are over.
//
// free_tier_players holds each player's own free days (see tierWelcome.js). The Diamond Welcome
// Month (restarts = 1) is a period like any other: it starts them from $0, and what they deposit in
// it decides the tier of the next 30 days. Other free tiers only lift, and leave the periods alone.
//
// Cashback follows the same periods: see cashbackService.js.
const db = require('./db');
const { easternDateString, addDays, toEasternWallTime } = require('./easternTime');
const { getTierThresholds } = require('./tierService');
const { leftSql } = require('./gameRooms');

const CHECK_SECONDS = 60;
const DEFAULT_DAYS = 30;
const MIN_DAYS = 7;
const MAX_DAYS = 365;

// A deposit that counts for tiers and cashback: completed, and sent to the game room.
const COUNTED_DEPOSIT_SQL = "transaction_type = 'send' AND LOWER(TRIM(transaction_status)) = 'completed' AND NULLIF(TRIM(gr_name), '') IS NOT NULL";

// The last of the `days` days that start on `day`.
const periodEnd = (day, days) => addDays(day, days - 1);
const cents = (value) => Math.round(Number(value || 0) * 100);

const nowWall = () => toEasternWallTime(new Date().toISOString());

// Every length a room has set, oldest first: { at, days }, from when (Eastern clock time).
async function getPeriodLengths(conn, gameRoomId) {
  const [rows] = await conn.query(
    "SELECT days, DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS at FROM tier_period_lengths WHERE game_room_id = ? ORDER BY starts_at, id",
    [gameRoomId],
  );
  return rows;
}

// Pure: the length of a period that starts at `at`.
const lengthAt = (lengths, at) => Number(lengths.findLast((length) => length.at <= at)?.days || DEFAULT_DAYS);

// The length new periods get now.
const getPeriodDays = async (conn, gameRoomId) => lengthAt(await getPeriodLengths(conn, gameRoomId), nowWall());

const validPeriodDays = (days) => Number.isInteger(days) && days >= MIN_DAYS && days <= MAX_DAYS;

const setPeriodDays = (conn, gameRoomId, days, setBy) => conn.query(
  'INSERT INTO tier_period_lengths (game_room_id, days, starts_at, set_by) VALUES (?, ?, ?, ?)',
  [gameRoomId, days, nowWall(), setBy],
);

// Every player's own free days, oldest first: Map(phone -> [{ tier, restarts, from, to, endsOn }]).
// They run from `from` until just before `to`, Eastern clock times.
async function getFreeDays(conn, gameRoomId, phones = null) {
  const [rows] = await conn.query(
    `SELECT phone, tier, restarts, DATE_FORMAT(from_eastern, '%Y-%m-%d %H:%i:%s') AS \`from\`, DATE_FORMAT(to_eastern, '%Y-%m-%d %H:%i:%s') AS \`to\`,
            DATE_FORMAT(ends_on, '%Y-%m-%d') AS endsOn
     FROM free_tier_players WHERE game_room_id = ?${phones ? ' AND phone IN (?)' : ''} ORDER BY from_eastern, id`,
    [gameRoomId, ...(phones ? [phones] : [])],
  );
  const players = new Map();
  for (const { phone, ...row } of rows) {
    if (!players.has(phone)) players.set(phone, []);
    players.get(phone).push({ ...row, restarts: Boolean(Number(row.restarts)) });
  }
  return players;
}

const dayOf = (at) => at.slice(0, 10);

// The place of the tier that `volume` (in cents) reaches in `steps`. Everyone is at least Bronze.
const stepFor = (volume, steps) => Math.max(0, steps.findLastIndex((step, index) => index === 0 || cents(step.minimum) <= volume));

// Pure: a player's deposits one by one through their periods. `deposits` are all of their counted
// deposits, { at, amount }, oldest first; stepsOf gives the tier amounts that count for one (and,
// without a deposit, those of now). Returns { rows, period }: for each deposit its period, the total
// `before` it and the tier `held` when it came, and the period they are in at `until`.
function walkPeriods(deposits, { freeDays = [], lengths = [], stepsOf, until = null }) {
  const restarts = freeDays.filter((free) => free.restarts);
  let period = null;
  const begin = (from, tier, more = {}) => ({ tier, from, ends: periodEnd(dayOf(from), lengthAt(lengths, from)), volume: 0, renew: 0, countingFrom: from, free: null, ...more });
  const goTo = (at, steps) => {
    for (;;) {
      const next = restarts[0]?.from <= at ? restarts[0] : null;
      const over = period && period.ends < dayOf(at);
      if (next && !(over && period.ends < dayOf(next.from))) {
        period = begin(next.from, 0, { ends: next.endsOn, free: next });
        restarts.shift();
      } else if (over) {
        const tier = stepFor(period.renew, steps);
        period = tier ? begin(`${addDays(period.ends, 1)} 00:00:00`, tier) : null;
      } else return;
    }
  };
  const rows = deposits.map((deposit) => {
    const { at } = deposit;
    const steps = stepsOf(deposit);
    goTo(at, steps);
    if (!period) period = begin(at, 0);
    const before = period.volume;
    const held = period.free ? stepFor(before, steps) : period.tier;
    period.volume += cents(deposit.amount);
    period.renew += cents(deposit.amount);
    const reached = stepFor(period.volume, steps);
    if (!period.free && reached > period.tier) period = begin(at, reached, { volume: period.volume, countingFrom: period.countingFrom });
    return { period, before, held };
  });
  if (until) goTo(until, stepsOf(null));
  return { rows, period };
}

const NO_PERIOD = { tier: 'Bronze', volume: 0, renew: 0, from: null, ends: null, countingFrom: null };

// Pure: where a player is on `today`: { tier, volume, renew, from, ends, countingFrom }. During their
// free Diamond days the tier is the one they have earned so far.
function currentPeriod(deposits, { thresholds, today, freeDays = [], lengths = [] }) {
  const steps = thresholds.map(({ name, minimum }) => ({ tier: name, minimum: Number(minimum) }));
  const { period } = walkPeriods(deposits, { freeDays, lengths, stepsOf: () => steps, until: `${today} 23:59:59` });
  if (!period) return NO_PERIOD;
  const { volume, renew, from, ends, countingFrom } = period;
  return { tier: steps[period.free ? stepFor(renew, steps) : period.tier].tier, volume: volume / 100, renew: renew / 100, from, ends, countingFrom };
}

// Counts players again from their stored deposits: one player, some, or everyone in a room.
async function recountPlayers(conn, gameRoomId, { phone = null, phones = phone ? [phone] : null, now = new Date(), thresholds = null } = {}) {
  if (phones && !phones.length) return [];
  const only = phones ? ' AND phone IN (?)' : '';
  const params = [gameRoomId, ...(phones ? [phones] : [])];
  // Locked first, so a deposit coming in right now is counted before or after this, never missed.
  const [players] = await conn.query(
    `SELECT phone, reward_tier, tier_override, tier_override_up, DATE_FORMAT(period_ends, '%Y-%m-%d') AS period_ends FROM customer_usage WHERE game_room_id = ?${only} FOR UPDATE`, params,
  );
  if (!players.length) return [];
  const [rows] = await conn.query(
    `SELECT phone, transaction_amount AS amount, DATE_FORMAT(transaction_datetime, '%Y-%m-%d %H:%i:%s') AS at FROM transactions
     WHERE game_room_id = ?${only} AND ${COUNTED_DEPOSIT_SQL}
       AND transaction_datetime > ${leftSql('left_at_eastern', 'transactions.phone', 'transactions.game_room_id')} ORDER BY transaction_datetime, transaction_id`,
    params,
  );
  const deposits = new Map(players.map((player) => [player.phone, []]));
  for (const row of rows) deposits.get(row.phone)?.push(row);
  const free = await getFreeDays(conn, gameRoomId, phones);
  const lengths = await getPeriodLengths(conn, gameRoomId);
  const tiers = thresholds || await getTierThresholds(conn, gameRoomId);
  const today = easternDateString(now);
  const results = [];
  for (const player of players) {
    const freeDays = free.get(player.phone) || [];
    const { tier, volume, renew, from, ends, countingFrom } = currentPeriod(deposits.get(player.phone), { thresholds: tiers, today, freeDays, lengths });
    await conn.query(
      'UPDATE customer_usage SET period_volume = ?, period_renew = ?, period_from = ?, period_ends = ?, counting_from = ?, reward_tier = ?, tier_day = ? WHERE phone = ? AND game_room_id = ?',
      [volume, renew, from, ends, countingFrom, tier, today, player.phone, gameRoomId],
    );
    results.push({ phone: player.phone, previousTier: player.reward_tier, tier, override: player.tier_override, up: Boolean(Number(player.tier_override_up)), previousEnds: player.period_ends, ends, freeDays });
  }
  return results;
}

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const rank = (tier) => TIERS.indexOf(tier) + 1;
const dateText = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// Pure: what a player reads when their days are over, or null when nothing they see changes. A tier
// set by hand holds them down or lifts them, and free days lift them, so only a tier they really see is news.
// The end of the free Diamond days has its own message (tierWelcome.js).
function newDaysMessage({ previousTier, tier, override, up = false, previousEnds, ends, freeDays }, { now, days }) {
  if (freeDays.some((free) => free.restarts && free.endsOn === previousEnds)) return null;
  const lifted = Math.max(1, ...freeDays.filter((free) => free.from <= now && now < free.to).map((free) => rank(free.tier)));
  const least = Math.max(lifted, up ? rank(override) : 1);
  const most = (!up && rank(override)) || TIERS.length;
  const seen = (name) => Math.min(most, Math.max(rank(name), least));
  const before = seen(previousTier);
  const after = seen(tier);
  // Lifted by free days or by hand, or held down by hand, both before and after: they see no difference.
  if (before === after && (after > rank(tier) || (override && most <= after))) return null;
  if (rank(tier) > 1 && after === rank(tier)) {
    return before === after
      ? { title: `You stay ${tier}`, text: `Your deposits earned ${tier} again: you keep it until ${dateText(ends)}. New deposits now count for the days after that.` }
      : { title: `You are now ${tier}`, text: `Your deposits in your last days earned ${tier}: you keep it until ${dateText(ends)}. New deposits can move you up.` };
  }
  if (before === after) return null;
  return { title: 'Your tier starts again', text: `You are now ${TIERS[after - 1]} and your deposits start again from $0. Your next deposit starts a new ${days} days. Your points stay.` };
}

// Ends the periods that are over and starts the next ones. Running late (or twice) gives the same answer.
async function startTierDay({ now = new Date() } = {}) {
  const day = easternDateString(now);
  const [due] = await db.query("SELECT game_room_id AS room, phone, period_ends < ? AS ended FROM customer_usage WHERE period_ends < ? OR tier_day = ''", [day, day]);
  if (!due.length) return 0;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    for (const room of new Set(due.map((row) => row.room))) {
      const mine = due.filter((row) => row.room === room);
      const ended = new Set(mine.filter((row) => Number(row.ended)).map((row) => row.phone));
      const results = await recountPlayers(conn, room, { phones: mine.map((row) => row.phone), now });
      const days = await getPeriodDays(conn, room);
      const messages = results.filter((row) => ended.has(row.phone) && row.previousEnds < day)
        .map((row) => ({ phone: row.phone, message: newDaysMessage(row, { now: toEasternWallTime(now.toISOString()), days }) })).filter((row) => row.message);
      const [approved] = messages.length
        ? await conn.query("SELECT phone FROM applications WHERE game_room_id = ? AND status = 'approved' AND phone IN (?)", [room, messages.map((row) => row.phone)]) : [[]];
      const members = new Set(approved.map((row) => row.phone));
      for (const { phone, message } of messages) {
        if (!members.has(phone)) continue;
        await conn.query(
          `INSERT INTO notifications (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
           VALUES ('customer', ?, ?, ?, 'info', ?, '/customer/tiers', ?, ?) ON DUPLICATE KEY UPDATE id = id`,
          [phone, message.title, message.text, `tier-day:${day}:${phone}`.slice(0, 128), JSON.stringify({ kind: 'tier_day', actionLabel: 'View my tier' }), room],
        );
      }
    }
    await conn.commit();
    return due.length;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Awaited before the server takes requests, so nobody sees an old tier after a restart.
async function startTierDayJobs() {
  const run = () => startTierDay().catch((error) => console.error('daily tier check failed:', error));
  await run();
  setInterval(run, CHECK_SECONDS * 1000).unref();
}

module.exports = {
  COUNTED_DEPOSIT_SQL, MIN_DAYS, MAX_DAYS, getPeriodLengths, lengthAt, getPeriodDays, validPeriodDays, setPeriodDays,
  getFreeDays, walkPeriods, currentPeriod, newDaysMessage, recountPlayers, startTierDay, startTierDayJobs,
};

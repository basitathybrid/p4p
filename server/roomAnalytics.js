// The Analytics page (Damian's picture, 2026-12-30): what players spent and what they were given in a
// period, next to the same length of time just before. Only for the room's master account, who sees
// that room; the platform owner sees every room, together or one by one.
//
// Days are US Eastern. "Spend" is the same deposits that count for tiers (completed, before PayFe's fees).
// "Rewards" are the free points in dollars at each room's own rate; cashback and birthday freeplay are
// counted beside them, so nothing is counted twice.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { isOwnerRequest } = require('./roomFeatures');
const { onlineNow } = require('./onlinePlayers');
const { COUNTED_DEPOSIT_SQL } = require('./tierPeriod');
const { shownTierSql } = require('./tierWelcome');
const { addDays, easternDateString, easternIso, toEasternWallTime } = require('./easternTime');

const PRESETS = { today: 1, 7: 7, 30: 30, 90: 90 };
const MAX_DAYS = 366;
const DAILY_UP_TO = 92; // longer periods are drawn by week
const TOP = 100;
const DEFAULT_RATE = 1000; // as in gameCredit.js
const TIERS = ['Diamond', 'Gold', 'Silver', 'Bronze'];
const REWARDS = {
  missions: 'Daily missions', spin: 'Daily Spin', free_games: 'Free games', deposits: 'Points on deposits', first_players: 'First players bonus', happy_hour: 'Happy hour',
  login_bonus: 'Login bonus', comments: 'Comment rewards', by_hand: 'Points added by hand', monthly: 'Monthly leaderboard', referrals: 'Refer a Friend', birthday: 'Birthday Freeplay', cashback: 'Cashback',
};

const cents = (value) => Math.round(Number(value || 0) * 100);
const isDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) && !Number.isNaN(Date.parse(day)) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

// Pure: the period asked for and the one before it, as Eastern clock times (from included, until not).
// A period that is still running is compared with the same part of the one before: today until 3 PM
// with yesterday until 3 PM. Null when the dates cannot be used.
function periodOf({ range = '30', from, to }, now) {
  const [today, clock] = now.split(' ');
  const key = String(range);
  let days = PRESETS[key];
  if (key === 'custom') {
    if (!isDay(from) || !isDay(to) || from > to || to > today) return null;
    days = daysBetween(from, to);
    if (days > MAX_DAYS) return null;
  } else {
    if (!Object.hasOwn(PRESETS, key)) return null;
    to = today;
    from = addDays(today, 1 - days);
  }
  return {
    key, from, to, days,
    start: `${from} 00:00:00`, end: `${addDays(to, 1)} 00:00:00`,
    beforeStart: `${addDays(from, -days)} 00:00:00`,
    beforeEnd: to === today ? `${addDays(to, -days)} ${clock}` : `${from} 00:00:00`,
  };
}

// Pure: the change in percent, one decimal. Null when there was nothing before to compare with.
const changeOf = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

// Pure: one point for every hour of a day, every day, or every week, also those without a deposit.
// `rows` are { at, amount } with at = 'YYYY-MM-DD HH'.
function trendOf(rows, { from, to, days }, now) {
  const unit = days === 1 ? 'hour' : days <= DAILY_UP_TO ? 'day' : 'week';
  const points = new Map();
  if (unit === 'hour') {
    const last = now.startsWith(from) ? Number(now.slice(11, 13)) : 23;
    for (let hour = 0; hour <= last; hour += 1) points.set(`${from} ${String(hour).padStart(2, '0')}`, 0);
  } else {
    for (let day = from; day <= to; day = addDays(day, unit === 'day' ? 1 : 7)) points.set(day, 0);
  }
  for (const { at, amount } of rows) {
    const day = at.slice(0, 10);
    const key = unit === 'hour' ? at : unit === 'day' ? day : addDays(from, Math.floor((daysBetween(from, day) - 1) / 7) * 7);
    points.set(key, (points.get(key) || 0) + cents(amount));
  }
  return { unit, points: [...points].map(([at, amount]) => ({ at, amount: amount / 100 })) };
}

// The moments of a period in the three clocks the tables use.
const utcOf = (wall) => new Date(easternIso(wall)).toISOString().slice(0, 19).replace('T', ' ');
const LOCAL = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';

// SQL for "in this period or the one before": `now` is 1 or 0.
function windowOf(column, clock, period) {
  const slot = clock === 'local' ? LOCAL : '?';
  const as = clock === 'eastern' ? (wall) => wall : utcOf;
  return {
    now: `${column} >= ${slot}`, nowParams: [as(period.start)],
    where: `((${column} >= ${slot} AND ${column} < ${slot}) OR (${column} >= ${slot} AND ${column} < ${slot}))`,
    params: [period.start, period.end, period.beforeStart, period.beforeEnd].map(as),
  };
}

// Everything that gives points, except cashback (which is kept in dollars): see getPointsSummary in gameCredit.js.
const POINTS = [
  { source: "'missions'", table: 'customer_points_ledger', at: 'created_at' },
  { source: "'spin'", table: 'daily_spins', at: 'created_at' },
  { source: "'free_games'", table: 'mini_game_runs', at: 'created_at', only: 'points > 0' },
  { source: "'deposits'", table: 'deposit_points', at: 'created_at' },
  { source: 'kind', table: 'promo_awards', at: 'created_at', only: "status = 'given'" },
  { source: "'comments'", table: 'feed_comment_awards', at: 'created_at', only: "status = 'given'" },
  { source: "IF(request_key LIKE 'monthly:%', 'monthly', 'by_hand')", table: 'manual_points', at: 'created_at', only: "status = 'given'" },
  { source: "'referrals'", table: 'referrals', phone: 'inviter_phone', points: 'inviter_points', at: 'COALESCE(rewarded_at_utc, joined_at_utc)', clock: 'utc', only: "status = 'rewarded'" },
  { source: "'referrals'", table: 'referrals', phone: 'friend_phone', points: 'friend_points', at: 'COALESCE(rewarded_at_utc, joined_at_utc)', clock: 'utc', only: "status = 'rewarded'" },
];

async function pointsGiven(rooms, period) {
  const lists = await Promise.all(POINTS.map(async ({ source, table, phone = 'phone', points = 'points', at, clock = 'local', only = '1 = 1' }) => {
    const { now, nowParams, where, params } = windowOf(at, clock, period);
    const [rows] = await db.query(
      `SELECT ${source} AS source, game_room_id AS room, ${phone} AS phone, ${now} AS now, SUM(${points}) AS points
       FROM ${table} WHERE game_room_id IN (?) AND ${only} AND ${where} GROUP BY 1, 2, 3, 4`,
      [...nowParams, rooms, ...params],
    );
    return rows;
  }));
  return lists.flat().map((row) => ({ ...row, now: Boolean(Number(row.now)), points: Number(row.points) }));
}

// One number per period: { now, before }.
async function totals({ sql, table, at, clock, only = '1 = 1' }, rooms, period) {
  const { now, nowParams, where, params } = windowOf(at, clock, period);
  const [rows] = await db.query(`SELECT ${now} AS now, ${sql} AS value FROM ${table} WHERE game_room_id IN (?) AND ${only} AND ${where} GROUP BY 1`, [...nowParams, rooms, ...params]);
  const of = (wanted) => Number(rows.find((row) => Boolean(Number(row.now)) === wanted)?.value || 0);
  return { now: of(true), before: of(false) };
}

const playerKey = (row) => `${row.room}:${row.phone}`;
const sum = (rows, value) => rows.reduce((total, row) => total + value(row), 0);

async function analyticsOf(rooms, period, now) {
  const deposits = windowOf('t.transaction_datetime', 'eastern', period);
  const counted = `t.game_room_id IN (?) AND ${COUNTED_DEPOSIT_SQL}`;
  const [[spent], [hours], [members], [rates], points, cashback, birthday, redeemed, joined] = await Promise.all([
    db.query(`SELECT t.game_room_id AS room, t.phone, ${deposits.now} AS now, SUM(t.transaction_amount) AS amount
      FROM transactions t WHERE ${counted} AND ${deposits.where} GROUP BY 1, 2, 3`, [...deposits.nowParams, rooms, ...deposits.params]),
    db.query(`SELECT DATE_FORMAT(t.transaction_datetime, '%Y-%m-%d${period.days === 1 ? ' %H' : ''}') AS at, SUM(t.transaction_amount) AS amount
      FROM transactions t WHERE ${counted} AND t.transaction_datetime >= ? AND t.transaction_datetime < ? GROUP BY 1`, [rooms, period.start, period.end]),
    db.query(`SELECT a.game_room_id AS room, a.phone, a.name, COALESCE(${shownTierSql('u')}, 'Bronze') AS tier, a.status = 'approved' AND a.left_at IS NULL AS member
      FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id WHERE a.game_room_id IN (?)`, [rooms]),
    db.query('SELECT game_room_id AS room, points_per_dollar AS rate FROM game_credit_settings WHERE game_room_id IN (?)', [rooms]),
    pointsGiven(rooms, period),
    totals({ sql: 'SUM(amount)', table: 'cashback_deposits', at: 'deposited_at', clock: 'eastern' }, rooms, period),
    totals({ sql: 'SUM(amount)', table: 'birthday_freeplay_grants', at: 'given_at', clock: 'local', only: "status = 'given'" }, rooms, period),
    totals({ sql: 'SUM(amount_dollars)', table: 'game_credit_requests', at: 'processed_at', clock: 'local', only: "status = 'completed'" }, rooms, period),
    totals({ sql: 'COUNT(*)', table: 'applications', at: 'COALESCE(signed_up_at_utc, submitted_at)', clock: 'utc', only: "status <> 'rejected'" }, rooms, period),
  ]);

  const rateOf = new Map(rates.map((row) => [row.room, Number(row.rate) || DEFAULT_RATE]));
  const dollars = (row) => row.points / (rateOf.get(row.room) || DEFAULT_RATE);
  const players = new Map(members.map((row) => [playerKey(row), row]));
  const both = (rows, value) => ({ now: sum(rows.filter((row) => row.now), value), before: sum(rows.filter((row) => !row.now), value) });
  const spends = spent.map((row) => ({ ...row, now: Boolean(Number(row.now)), amount: cents(row.amount) })).filter((row) => row.amount > 0);
  const spend = both(spends, (row) => row.amount / 100);
  // A person who plays in two rooms is one customer.
  const people = (wanted) => new Set(spends.filter((row) => row.now === wanted).map((row) => row.phone)).size;
  const active = { now: people(true), before: people(false) };
  const rewards = both(points, dollars);
  const average = (when) => (active[when] ? spend[when] / active[when] : 0);
  const figure = ({ now: value, before }) => ({ value: cents(value) / 100, change: changeOf(value, before) });

  const pointsNow = points.filter((row) => row.now);
  const pointsOf = new Map();
  for (const row of pointsNow) pointsOf.set(playerKey(row), (pointsOf.get(playerKey(row)) || 0) + row.points);
  const spendersNow = spends.filter((row) => row.now).sort((a, b) => b.amount - a.amount);
  const expense = { now: rewards.now + cashback.now + birthday.now, before: rewards.before + cashback.before + birthday.before };
  const parts = Object.entries(REWARDS).map(([key, label]) => {
    const rows = pointsNow.filter((row) => row.source === key);
    const amount = key === 'cashback' ? cashback.now : key === 'birthday' ? birthday.now : sum(rows, dollars);
    return { key, label, dollars: cents(amount) / 100, points: ['cashback', 'birthday'].includes(key) ? null : sum(rows, (row) => row.points) };
  }).filter((part) => part.dollars > 0 || part.points > 0).sort((a, b) => b.dollars - a.dollars);

  const tiers = TIERS.map((tier) => ({ tier, members: 0, active: 0, spend: 0 }));
  const tierOf = (name) => tiers.find((row) => row.tier === name) || tiers[TIERS.length - 1];
  for (const row of members) if (Number(row.member)) tierOf(row.tier).members += 1;
  for (const row of spendersNow) {
    const player = players.get(playerKey(row));
    if (!player || !Number(player.member)) continue;
    tierOf(player.tier).active += 1;
    tierOf(player.tier).spend += row.amount;
  }

  return {
    totals: {
      spend: figure(spend), active: figure(active), points: figure(both(points, (row) => row.points)), cashback: figure(cashback),
      rewards: figure(rewards), joined: figure(joined), average: figure({ now: average('now'), before: average('before') }), redeemed: figure(redeemed),
    },
    trend: trendOf(hours, period, now),
    spenders: spendersNow.slice(0, TOP).map((row) => {
      const player = players.get(playerKey(row));
      return { room: row.room, phone: row.phone, name: player?.name || 'Player', tier: player?.tier || 'Bronze', spend: row.amount / 100, points: pointsOf.get(playerKey(row)) || 0 };
    }),
    tiers: tiers.map((row) => ({ ...row, spend: row.spend / 100 })),
    members: sum(tiers, (row) => row.members),
    rewards: { ...figure(expense), ratio: spend.now > 0 ? Math.round((expense.now / spend.now) * 10000) / 100 : null, parts },
  };
}

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireSupervisorAuth, requireMaster);

const NOT_YOURS = { success: false, code: 'FORBIDDEN', message: 'You can only see your own game room.' };
// The rooms a request is about: their own, and for the platform owner &room=all or a room's id.
async function roomsAsked(req) {
  const own = requestRoomId(req);
  const owner = await isOwnerRequest(req);
  const [list] = await db.query('SELECT id, name FROM game_rooms WHERE ? OR id = ? ORDER BY id', [owner, own]);
  const asked = String(req.query.room || (owner ? 'all' : own));
  return { own, owner, list, asked, rooms: asked === 'all' && owner ? list : list.filter((room) => String(room.id) === asked) };
}

// Who has the app open at this moment.
router.get('/online', async (req, res) => {
  try {
    const { own, list, rooms } = await roomsAsked(req);
    if (!rooms.length) return res.status(403).json(NOT_YOURS);
    const names = new Map(list.map((room) => [room.id, room.name]));
    const { online, players } = await onlineNow(rooms.map((room) => room.id));
    return res.json({ success: true, online, players: players.map(({ phone, roomId, ...player }, index) => ({ ...player, key: index, room: names.get(roomId), phone: roomId === own ? phone : null })) });
  } catch (error) {
    console.error('load online players failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load who is online.' });
  }
});

// ?range=today|7|30|90|custom&from=&to= and &room= as above.
router.get('/', async (req, res) => {
  try {
    const { own, owner, list, asked, rooms } = await roomsAsked(req);
    if (!rooms.length) return res.status(403).json(NOT_YOURS);
    const now = toEasternWallTime(new Date().toISOString());
    const period = periodOf(req.query, now);
    if (!period) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Choose a first and a last day, not in the future and at most ${MAX_DAYS} days.` });
    const result = await analyticsOf(rooms.map((room) => room.id), period, now);
    // A player opens in Player Details, which shows the room the supervisor works in. Phone numbers
    // are sent only for those.
    const names = new Map(list.map((room) => [room.id, room.name]));
    const spenders = result.spenders.map(({ phone, room, ...row }) => ({ ...row, room: names.get(room), phone: room === own ? phone : null }));
    return res.json({
      success: true, owner, ...result, spenders, today: easternDateString(), rooms: list, room: asked === 'all' ? 'all' : rooms[0].id,
      period: { key: period.key, from: period.from, to: period.to, days: period.days },
    });
  } catch (error) {
    console.error('load analytics failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the numbers. Please try again.' });
  }
});

module.exports = { router, periodOf, changeOf, trendOf, windowOf, MAX_DAYS, POINTS };

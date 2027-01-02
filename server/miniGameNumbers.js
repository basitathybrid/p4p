// The Mini Games numbers on the Analytics page: which of our own games is played most, by how many
// players, when, and for how long. Only for the grandmaster (user, 2027-01-01).
//
// Days are US Eastern, and every period is compared with the one before, as in roomAnalytics.js.
// A "game" is every start of a game or of a level, also for practice (mini_game_plays).
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { requirePlatformOwner } = require('./roomFeatures');
const { shownTierSql } = require('./tierWelcome');
const { CLAIM, GAMES } = require('./miniGames');
const { MAX_DAYS, changeOf, periodOf, trendOf, windowOf } = require('./roomAnalytics');
const { easternDateString, toEasternWallTime } = require('./easternTime');

const TOP = 100;
const sum = (rows, value) => rows.reduce((total, row) => total + value(row), 0);
const personKey = (row) => `${row.room}:${row.phone}`;
// Changes an SQL time of the database's own clock into UTC.
const UTC = (column) => `TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, NOW(), UTC_TIMESTAMP()), ${column})`;

// Pure. `plays`: { now, game, room, phone, plays, practice, seconds, timed }, one row per player, game and period;
// `won`: { now, game, room, phone, won, claimed }; `hours`: { game, at: 'YYYY-MM-DD HH' in UTC, plays }.
function numbersOf({ plays, won, hours, names, period, now }) {
  const people = (rows) => new Set(rows.map((row) => row.phone)).size;
  const both = (rows, read) => [read(rows.filter((row) => row.now)), read(rows.filter((row) => !row.now))];
  const figure = ([value, before]) => ({ value: Math.round(value * 10) / 10, change: changeOf(value, before) });
  const played = (rows) => sum(rows, (row) => row.plays);
  const seconds = (rows) => sum(rows, (row) => row.seconds);
  const average = (rows) => { const timed = sum(rows, (row) => row.timed); return timed ? Math.round(seconds(rows) / timed) : null; };
  const current = plays.filter((row) => row.now);
  const total = played(current);
  // A game that left the list keeps its numbers.
  const ids = [...new Set([...Object.keys(GAMES), ...current.map((row) => row.game)])];
  const games = ids.map((id) => {
    const rows = plays.filter((row) => row.game === id);
    const mine = rows.filter((row) => row.now);
    return {
      id, name: GAMES[id]?.name || id, plays: played(mine), change: changeOf(...both(rows, played)), players: people(mine), practice: sum(mine, (row) => row.practice),
      seconds: seconds(mine), averageSeconds: average(mine), points: sum(won.filter((row) => row.now && row.game === id), (row) => row.won),
    };
  }).sort((a, b) => b.plays - a.plays || b.players - a.players);

  const players = new Map();
  for (const row of current) {
    const key = personKey(row);
    const person = players.get(key) || { room: row.room, phone: row.phone, plays: 0, seconds: 0, points: 0, favorite: null, most: 0 };
    person.plays += row.plays;
    person.seconds += row.seconds;
    if (row.plays > person.most) Object.assign(person, { most: row.plays, favorite: GAMES[row.game]?.name || row.game });
    players.set(key, person);
  }
  for (const row of won) if (row.now && players.has(personKey(row))) players.get(personKey(row)).points += row.won;
  const top = [...players.values()].sort((a, b) => b.plays - a.plays || b.seconds - a.seconds).slice(0, TOP).map(({ most, ...person }) => ({
    ...person, name: names.get(personKey(person))?.name || 'Player', tier: names.get(personKey(person))?.tier || 'Bronze',
  }));

  const eastern = hours.map((row) => ({ game: row.game, at: toEasternWallTime(`${row.at.replace(' ', 'T')}:00:00Z`).slice(0, 13), amount: row.plays }));
  const trendFor = (rows) => trendOf(rows, period, now);
  const clock = Array.from({ length: 24 }, () => 0);
  for (const row of eastern) clock[Number(row.at.slice(11, 13))] += row.amount;

  return {
    totals: {
      plays: figure(both(plays, played)), players: figure(both(plays, people)), seconds: figure(both(plays, seconds)), points: figure(both(won, (rows) => sum(rows, (row) => row.won))),
    },
    small: {
      perPlayer: current.length ? Math.round((total / people(current)) * 10) / 10 : 0, averageSeconds: average(current),
      // Games from before the time was measured have none (NULL), so "plays x average" is more than the time played.
      timed: sum(current, (row) => row.timed),
      practice: sum(current, (row) => row.practice), claimed: sum(won.filter((row) => row.now), (row) => row.claimed),
    },
    games, players: top, clock,
    trends: Object.fromEntries([['all', trendFor(eastern)], ...ids.map((id) => [id, trendFor(eastern.filter((row) => row.game === id))])]),
  };
}

async function miniGameNumbers(period, now) {
  const played = windowOf('started_at', 'local', period);
  const won = windowOf('created_at', 'local', period);
  const [[plays], [points], [hours], [[clock]]] = await Promise.all([
    db.query(`SELECT ${played.now} AS now, game, game_room_id AS room, phone, COUNT(*) AS plays, SUM(for_points = 0) AS practice, COALESCE(SUM(seconds), 0) AS seconds, COUNT(seconds) AS timed
      FROM mini_game_plays WHERE ${played.where} GROUP BY 1, 2, 3, 4`, [...played.nowParams, ...played.params]),
    db.query(`SELECT ${won.now} AS now, game, game_room_id AS room, phone, SUM(earned_points) AS won, SUM(IF(game = ?, points, 0)) AS claimed
      FROM mini_game_runs WHERE ${won.where} GROUP BY 1, 2, 3, 4 HAVING won > 0 OR claimed > 0`, [...won.nowParams, CLAIM, ...won.params]),
    db.query(`SELECT game, at, COUNT(*) AS plays FROM (SELECT game, DATE_FORMAT(${UTC('started_at')}, '%Y-%m-%d %H') AS at, ${played.now} AS now FROM mini_game_plays WHERE ${played.where}) p
      WHERE now = 1 GROUP BY 1, 2`, [...played.nowParams, ...played.params]),
    db.query(`SELECT DATE_FORMAT(${UTC('applied_at')}, '%Y-%m-%dT%H:%i:%sZ') AS since FROM schema_migrations WHERE id = '106_mini_game_plays'`),
  ]);
  const numbers = (rows) => rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, ['game', 'phone', 'at'].includes(key) ? value : key === 'now' ? Boolean(Number(value)) : Number(value)])));
  const phones = [...new Set(plays.map((row) => row.phone))];
  const [members] = phones.length ? await db.query(`SELECT a.game_room_id AS room, a.phone, a.name, COALESCE(${shownTierSql('u')}, 'Bronze') AS tier
    FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id WHERE a.phone IN (?)`, [phones]) : [[]];
  return {
    ...numbersOf({ plays: numbers(plays), won: numbers(points), hours: numbers(hours), names: new Map(members.map((row) => [personKey(row), row])), period, now }),
    since: clock ? toEasternWallTime(clock.since).slice(0, 10) : null,
  };
}

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireSupervisorAuth, requirePlatformOwner);

// ?range=today|7|30|90|custom&from=&to=
router.get('/', async (req, res) => {
  try {
    const now = toEasternWallTime(new Date().toISOString());
    const period = periodOf(req.query, now);
    if (!period) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Choose a first and a last day, not in the future and at most ${MAX_DAYS} days.` });
    const own = requestRoomId(req);
    const { players, ...result } = await miniGameNumbers(period, now);
    return res.json({
      success: true, ...result, today: easternDateString(), period: { key: period.key, from: period.from, to: period.to, days: period.days },
      // Player Details opens only players of the room the grandmaster works in: phone numbers only for those.
      players: players.map(({ room, phone, ...row }) => ({ ...row, phone: room === own ? phone : null })),
    });
  } catch (error) {
    console.error('load mini game numbers failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the numbers. Please try again.' });
  }
});

module.exports = { router, numbersOf };

// The free points games on the Games page (Knockout Kang, Gorilla Smash): one point in a game is one
// Play4Perks point, up to a weekly limit per tier for all these games together (Damian, 2026-12-30).
// A week is Monday to Sunday, US Eastern.
//
// All or nothing (Damian, 2026-12-31): the points of a week first fill a meter. Only when everything the
// player can win that week is in it, they can claim it; what is not full by Monday 12 AM is gone. A full
// meter stays theirs until they claim it, also after that Monday. A row's earned_points are what it put
// in the meter, full_at when that meter was full, claimed_at when it was claimed. The claim itself is
// one row of the game CLAIM with the points, so the balance and every total count it by themselves.
//
// The games run in the player's browser, so what they report is never trusted as it is:
//   - a run is started here, belongs to one player and one game, and starting another one ends it;
//   - points count only as fast as the game can really give them, measured with the server's clock;
//   - a run gives at most the game's own maximum, a week at most the tier's limit;
//   - a game of levels (Perk Pop, Ring Queenz) is not believed at all: the server deals the board, gets the player's
//     moves and plays them again itself, in Ring Queenz with the rival's answers. A level gives its points once a week;
//   - a game with one prize a day (Stella's Magic Rose, Candy Cartel) works the same way: the server gives the luck of the run and
//     plays its spins again. The days of the week are its levels, so a day gives its prize once;
//   - the rules for everything free (bonusRules.js) come first: the $25 unlock and Bronze's $25 in 30 days.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { leftSql, requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { loadConfig } = require('./gameCredit');
const { bonusStatus, dayText, heldBy, refusal } = require('./bonusRules');
const { shownName } = require('./leaderboard');
const PerkPop = require('./games/perkPopEngine');
const Stella = require('./games/stellaEngine');
const Candy = require('./games/candyEngine');
const Ring = require('./games/ringEngine');
const { addDays, easternDateString, easternIso } = require('./easternTime');

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond'];
const DEFAULT_LIMITS = { Bronze: 500, Silver: 1000, Gold: 1500, Diamond: 2500 };
const MAX_LIMIT = 1000000;
const RUN_HOURS = 2;
const CLAIM = 'weekly-claim';

// `steps`: the points a run can stand at, and the fewest seconds it takes to get there.
const GAMES = {
  // Five clean hits are a point. 15,000 fights played by a program in the game's own engine: the fastest had
  // 20 points after 104 seconds (Big Tank goes down and gets up again); three quarters of that is asked.
  'knockout-kang': { name: 'Knockout Kang', steps: [1, 2, 9, 11, 14, 19, 22, 28, 30, 36, 39, 40, 49, 50, 58, 60, 61, 69, 70, 77].map((least, index) => [index + 1, least]) },
  // A cleared wave gives 5, 5, 10, 10 and 20. Its enemies arrive over 20, 27, 35, 45 and 64 seconds; four fifths of that is asked.
  'gorilla-smash': { name: 'Gorilla Smash', steps: [[5, 16], [10, 40], [20, 71], [30, 110], [50, 164]] },
  // One point for every level, new each week. `replay` says whether the moves really win the level.
  'perk-pop': { name: 'Perk Pop', levels: PerkPop.LEVELS.length, replay: perkPopWon },
  // Once a day, a finished run (500 in the game) is 50 points. Spins are a string, one letter each; a spin takes
  // the game 4.48 seconds. `daily`: also goes on after the page was closed, or another game played.
  'stellas-magic-rose': { name: 'Stella’s Magic Rose', daily: true, prize: 50, spinSeconds: 4, replay: (seed, day, spins) => Boolean(Stella.replay(seed, spins)?.state.end) },
  // The same: a finished round is 400 in the game, a spin takes 4.48 seconds.
  'candy-cartel': { name: 'Candy Cartel', daily: true, prize: 50, spinSeconds: 4, replay: (seed, day, spins) => Boolean(Candy.replay(seed, spins)?.state.end) },
  // Ten rivals, each 10 points the first time it is beaten in a week.
  'ring-queenz': { name: 'Ring Queenz', levels: Ring.RANKS, prize: 10, replay: Ring.won },
};
// Nobody makes a move faster than this; a program that sends a finished level at once does.
const MOVE_SECONDS = 0.8;
const MOST_MOVES = 150;
// While a game is on the screen the app says so every 30 seconds (playClock.js). A longer silence is not played time.
const MOST_BEAT_SECONDS = 45;
const DAILY = Object.keys(GAMES).filter((game) => GAMES[game].daily);

// ---------- Rules (pure) ----------

// `moves` as the game wrote them down: [from, to] for a swap, ['blast', place] for a power.
function perkPopWon(seed, level, moves) {
  const game = new PerkPop({ seed, level });
  return moves.every((move) => Array.isArray(move) && move.length === 2
    && (PerkPop.BOOSTERS.includes(move[0]) ? game.booster(move[0], move[1]) : game.swap(move[0], move[1])).ok)
    && game.state.status === 'won';
}

// The board of a run follows from its number and our secret, so nobody chooses an easy one.
const seedOf = (run) => crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update(`mini-game:${run}`).digest().readUInt32BE(0) || 1;

// Monday is 1. The day's run of a daily game is its `level`.
const weekday = (day) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

// Are these moves of this kind of game, and could they be made in this time? The last spin may have only begun.
const isSpins = (moves) => typeof moves === 'string' && /^[a-u]{1,2000}$/.test(moves);
const slowEnough = (rules, moves, seconds) => seconds >= (rules.daily ? (moves.length - 1) * rules.spinSeconds : Math.floor(moves.length * MOVE_SECONDS));

// What a run may stand at: the highest step reached by both the points and the clock.
const believable = (game, points, seconds) => GAMES[game].steps.reduce((best, [worth, least]) => (worth <= points && least <= seconds ? worth : best), 0);

// The Monday of the week a day (YYYY-MM-DD) is in.
function weekStart(day) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function readSettings(body) {
  if (typeof body?.enabled !== 'boolean') return { error: 'Choose whether the games give points or not.' };
  const limits = Object.fromEntries(TIERS.map((tier) => [tier, body.limits?.[tier]]));
  if (TIERS.some((tier) => !Number.isSafeInteger(limits[tier]) || limits[tier] < 0 || limits[tier] > MAX_LIMIT)) {
    return { error: `Every weekly limit must be a whole number from 0 to ${MAX_LIMIT.toLocaleString('en-US')}.` };
  }
  return { enabled: body.enabled, limits };
}

// Where a player stands this week. `progress` is in the meter now, `ready` waits to be claimed
// (`readyWeek` of it from this week) and `done` was claimed this week. `left` is what can still be won
// now, `target` the full meter; `message` says why nothing more can be won.
function standing({ limits, bonus, progress = 0, ready = 0, readyWeek = 0, done = 0, week }) {
  const tier = TIERS.includes(bonus.tier) ? bonus.tier : 'Bronze';
  const limit = limits[tier];
  const won = done + readyWeek + progress;
  const weekLeft = Math.max(0, limit - won);
  // Bronze's $25 in 30 days: what waits in the meter will count there too.
  const freeLeft = bonus.leftPoints === null ? Infinity : Math.max(0, bonus.leftPoints - ready - progress);
  const nextWeek = addDays(week, 7);
  const locked = !bonus.unlocked;
  const left = locked ? 0 : Math.min(weekLeft, freeLeft);
  const reason = locked ? heldBy(bonus) : left > 0 ? null : ready + progress > 0 ? 'claim' : weekLeft === 0 ? 'week' : 'bonus';
  const waiting = ready + (left === 0 && !locked ? progress : 0);
  const messages = {
    locked: () => refusal(bonus).message,
    id: () => refusal(bonus).message,
    claim: () => `Your meter is full. Claim your ${waiting.toLocaleString('en-US')} points on the Games page.`,
    week: () => `You won all your ${limit.toLocaleString('en-US')} points of this week. New points start on ${dayText(nextWeek)}.`,
    bonus: () => (refusal(bonus) || refusal({ ...bonus, leftPoints: 0 })).message,
  };
  return {
    tier, limit, won, claimed: done, left, reason, message: reason ? messages[reason]() : null, nextWeek,
    target: locked ? limit : won + left, ready: waiting, endsAt: easternIso(`${nextWeek} 00:00:00`),
    nextTier: TIERS.slice(TIERS.indexOf(tier) + 1).find((name) => limits[name] > limit) || null,
  };
}

// ---------- Reading ----------

async function getSettings(conn, gameRoomId, lock = false) {
  const [[row]] = await conn.query(`SELECT enabled, limits, updated_by FROM mini_game_settings WHERE game_room_id = ?${lock ? ' FOR UPDATE' : ''}`, [gameRoomId]);
  const stored = typeof row?.limits === 'string' ? JSON.parse(row.limits) : row?.limits;
  return { enabled: Boolean(Number(row?.enabled)), limits: { ...DEFAULT_LIMITS, ...stored }, updatedBy: row?.updated_by || '' };
}

const isApproved = async (conn, gameRoomId, phone, lock = false) => {
  const [[row]] = await conn.query(`SELECT status FROM applications WHERE phone = ? AND game_room_id = ?${lock ? ' FOR UPDATE' : ''}`, [phone, gameRoomId]);
  return row?.status === 'approved';
};

const thisWeek = () => weekStart(easternDateString());

// What a player has put in the meter. Nothing from before they left the room counts, but what they claimed
// this week does: leaving the room and coming back never gives the same week twice.
async function readMeter(conn, gameRoomId, phone, week) {
  const here = `created_at > ${leftSql('left_at', 'mini_game_runs.phone', 'mini_game_runs.game_room_id')}`;
  const [[row]] = await conn.query(
    `SELECT COALESCE(SUM(IF(week_start = ? AND full_at IS NULL AND ${here}, earned_points, 0)), 0) AS progress,
       COALESCE(SUM(IF(full_at IS NOT NULL AND claimed_at IS NULL AND ${here}, earned_points, 0)), 0) AS ready,
       COALESCE(SUM(IF(week_start = ? AND full_at IS NOT NULL AND claimed_at IS NULL AND ${here}, earned_points, 0)), 0) AS readyWeek,
       COALESCE(SUM(IF(week_start = ? AND claimed_at IS NOT NULL, earned_points, 0)), 0) AS done
     FROM mini_game_runs WHERE game_room_id = ? AND phone = ?`,
    [week, week, week, gameRoomId, phone],
  );
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
}

// The levels that gave their point this week, per game. Leaving the room and coming back does not open them again.
async function readLevels(conn, gameRoomId, phone, game, week) {
  const [rows] = await conn.query('SELECT DISTINCT level FROM mini_game_runs WHERE game_room_id = ? AND phone = ? AND game = ? AND week_start = ? AND earned_points > 0 ORDER BY level', [gameRoomId, phone, game, week]);
  return rows.map((row) => Number(row.level));
}

async function readStanding(conn, gameRoomId, phone, limits, week) {
  const [bonus, meter] = [await bonusStatus(conn, phone, gameRoomId), await readMeter(conn, gameRoomId, phone, week)];
  const now = standing({ limits, bonus, ...meter, week });
  // The meter is full: from here on these points are the player's to claim, whatever happens later.
  if (now.reason === 'claim' && meter.progress > 0) {
    await conn.query('UPDATE mini_game_runs SET full_at = NOW() WHERE game_room_id = ? AND phone = ? AND week_start = ? AND full_at IS NULL AND earned_points > 0', [gameRoomId, phone, week]);
  }
  return now;
}

// ---------- Pages ----------

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });

// Who won most of this week's points in each game (Damian, 2027-01-02), as other players may see them: by nickname or
// first name. With equal points the one who had them first leads.
async function readLeaders(conn, gameRoomId, week) {
  const [rows] = await conn.query(
    `SELECT r.game, r.phone, SUM(r.earned_points) AS points, MAX(r.created_at) AS last, MAX(a.name) AS name, MAX(a.lounge_nickname) AS lounge_nickname
     FROM mini_game_runs r JOIN applications a ON a.phone = r.phone AND a.game_room_id = r.game_room_id AND a.status = 'approved' AND a.left_at IS NULL
     WHERE r.game_room_id = ? AND r.week_start = ? AND r.earned_points > 0 GROUP BY r.game, r.phone ORDER BY points DESC, last, r.phone`, [gameRoomId, week]);
  const leaders = {};
  for (const row of rows) if (Object.hasOwn(GAMES, row.game)) leaders[row.game] ||= { name: shownName(row), points: Number(row.points) };
  return leaders;
}

// `week` is null while the games are only for practice in this room.
router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await getSettings(db, gameRoomId);
    if (!settings.enabled || !(await isApproved(db, gameRoomId, req.customerPhone))) return res.json({ success: true, week: null });
    const week = thisWeek();
    return res.json({ success: true, week: await readStanding(db, gameRoomId, req.customerPhone, settings.limits, week), leaders: await readLeaders(db, gameRoomId, week) });
  } catch (error) {
    return serverError(res, 'load free games', error);
  }
});

// Where a daily game stands today: was its prize won, when is the next one, and the run that was begun.
async function readDaily(conn, gameRoomId, phone, game) {
  const [today, week] = [easternDateString(), thisWeek()];
  const levels = await readLevels(conn, gameRoomId, phone, game, week);
  const [[open]] = await conn.query(
    `SELECT run_id FROM mini_game_runs WHERE game_room_id = ? AND phone = ? AND game = ? AND week_start = ? AND level = ? AND ended = 0
       AND created_at > NOW() - INTERVAL ? MINUTE ORDER BY id DESC LIMIT 1`, [gameRoomId, phone, game, week, weekday(today), RUN_HOURS * 60 - 15]);
  const done = levels.includes(weekday(today));
  const run = (!done && open?.run_id) || null;
  return { levels, done, run, seed: run && seedOf(run), prize: GAMES[game].prize, opensIn: Math.max(0, Date.parse(easternIso(`${addDays(today, 1)} 00:00:00`)) - Date.now()) };
}

// What a game of levels, or a daily one, shows before it starts.
router.get('/levels/:game', requireCustomerAuth, async (req, res) => {
  const game = String(req.params.game);
  if (!Object.hasOwn(GAMES, game) || !(GAMES[game].levels || GAMES[game].daily)) return refuse(res, 404, 'NOT_FOUND', 'Unknown game.');
  try {
    if (GAMES[game].daily) {
      const [gameRoomId, phone] = [requestRoomId(req), req.customerPhone];
      const settings = await getSettings(db, gameRoomId);
      const open = settings.enabled && await isApproved(db, gameRoomId, phone);
      return res.json({ success: true, ...(await readDaily(db, gameRoomId, phone, game)), week: open ? await readStanding(db, gameRoomId, phone, settings.limits, thisWeek()) : null });
    }
    return res.json({ success: true, levels: await readLevels(db, requestRoomId(req), req.customerPhone, game, thisWeek()) });
  } catch (error) {
    return serverError(res, 'load game levels', error);
  }
});

// A run begins. `run` is null when nothing can be won now: the game is then for practice.
router.post('/runs', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const game = String(req.body?.game || '');
  if (!Object.hasOwn(GAMES, game)) return refuse(res, 400, 'VALIDATION_ERROR', 'Unknown game.');
  const { levels: most, daily } = GAMES[game];
  const level = most ? req.body.level : daily ? weekday(easternDateString()) : null;
  if (most && !(Number.isInteger(level) && level >= 1 && level <= most)) return refuse(res, 400, 'VALIDATION_ERROR', 'Unknown level.');
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // The player's own row is locked, so two phones of one player go one after the other.
    const approved = await isApproved(conn, gameRoomId, phone, true);
    const settings = await getSettings(conn, gameRoomId);
    let [run, week, levels, play, day, going] = [null, null, [], null, null, false];
    // `practice`: a daily game played after its prize is won. It is only counted.
    if (approved && settings.enabled && !(daily && req.body.practice === true)) {
      const monday = thisWeek();
      week = await readStanding(conn, gameRoomId, phone, settings.limits, monday);
      // A daily run waits for its player; it gives nothing for the time alone.
      await conn.query('UPDATE mini_game_runs SET ended = 1 WHERE game_room_id = ? AND phone = ? AND ended = 0 AND game NOT IN (?)', [gameRoomId, phone, DAILY]);
      if (daily) day = await readDaily(conn, gameRoomId, phone, game);
      if (most || daily) levels = day?.levels || await readLevels(conn, gameRoomId, phone, game, monday);
      if (week.left > 0 && day?.run) [run, going] = [day.run, true];
      else if (week.left > 0 && !levels.includes(level)) {
        if (daily) await conn.query('UPDATE mini_game_runs SET ended = 1 WHERE game_room_id = ? AND phone = ? AND ended = 0 AND game = ?', [gameRoomId, phone, game]);
        run = crypto.randomUUID();
        await conn.query('INSERT INTO mini_game_runs (run_id, game_room_id, phone, game, level, week_start) VALUES (?, ?, ?, ?, ?, ?)', [run, gameRoomId, phone, game, level, monday]);
      }
    }
    // Every game is counted for the grandmaster's numbers, also one for practice.
    if (approved) {
      play = (!going && run) || crypto.randomUUID();
      await conn.query('INSERT INTO mini_game_plays (play_id, game_room_id, phone, game, level, for_points) VALUES (?, ?, ?, ?, ?, ?)', [play, gameRoomId, phone, game, level, run ? 1 : 0]);
    }
    await conn.commit();
    return res.json({ success: true, run, play, week, ...((most || daily) && { levels, seed: run && seedOf(run) }), ...(day && { done: day.done, prize: day.prize, opensIn: day.opensIn }) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'start free game', error);
  } finally {
    conn.release();
  }
});

// The game is still on the player's screen. Only for the time in the grandmaster's numbers.
router.put('/plays/:id', requireCustomerAuth, async (req, res) => {
  try {
    await db.query(
      `UPDATE mini_game_plays SET seconds = seconds + LEAST(GREATEST(TIMESTAMPDIFF(SECOND, last_at, NOW()), 0), ?), last_at = NOW()
       WHERE play_id = ? AND game_room_id = ? AND phone = ? AND started_at > NOW() - INTERVAL ? HOUR`,
      [MOST_BEAT_SECONDS, String(req.params.id).slice(0, 36), requestRoomId(req), req.customerPhone, RUN_HOURS],
    );
    return res.json({ success: true });
  } catch (error) {
    return serverError(res, 'count played time', error);
  }
});

// Where the run stands now. The same points sent twice count once.
router.put('/runs/:id', requireCustomerAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const { points = 0, ended, moves } = req.body || {};
  if (moves !== undefined && ((!isSpins(moves) && (!Array.isArray(moves) || !moves.length || moves.length > MOST_MOVES)) || ended !== true)) return refuse(res, 400, 'VALIDATION_ERROR', 'Those moves are not right.');
  if (!Number.isSafeInteger(points) || points < 0 || points > 1000 || typeof ended !== 'boolean') return refuse(res, 400, 'VALIDATION_ERROR', 'Those points are not right.');
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const stop = async (...problem) => { await conn.rollback(); return refuse(res, ...problem); };
    if (!(await isApproved(conn, gameRoomId, phone, true))) return await stop(403, 'NOT_APPROVED', 'You can win points once your account is approved.');
    const settings = await getSettings(conn, gameRoomId);
    if (!settings.enabled) return await stop(409, 'GAMES_OFF', 'The games do not give points right now.');
    const [[run]] = await conn.query(
      `SELECT id, run_id, game, level, seen_points, earned_points, ended, full_at IS NOT NULL AS closed, DATE_FORMAT(week_start, '%Y-%m-%d') AS week, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS seconds
       FROM mini_game_runs WHERE run_id = ? AND game_room_id = ? AND phone = ?`,
      [String(req.params.id).slice(0, 36), gameRoomId, phone],
    );
    if (!run) return await stop(404, 'NOT_FOUND', 'This game was not found.');
    // A won level sent again because our answer got lost: it is told again, and gives nothing more.
    if (Number(run.ended) && Number(run.earned_points) && moves && (GAMES[run.game]?.levels || GAMES[run.game]?.daily)) {
      const week = await readStanding(conn, gameRoomId, phone, settings.limits, thisWeek());
      const levels = await readLevels(conn, gameRoomId, phone, run.game, thisWeek());
      await conn.commit();
      return res.json({ success: true, added: 0, runPoints: Number(run.earned_points), week, levels });
    }
    if (Number(run.ended) || Number(run.seconds) > RUN_HOURS * 3600 || !Object.hasOwn(GAMES, run.game)) return await stop(409, 'RUN_OVER', 'This game is over. Start a new one.');
    if (run.week !== thisWeek()) return await stop(409, 'NEW_WEEK', 'A new week has started. Play again to win its points.');
    const before = await readStanding(conn, gameRoomId, phone, settings.limits, run.week);
    const rules = GAMES[run.game];
    const most = rules.levels || rules.daily;
    let seen = Number(run.seen_points);
    if (most) {
      const levels = await readLevels(conn, gameRoomId, phone, run.game, run.week);
      const real = moves && isSpins(moves) === Boolean(rules.daily) && slowEnough(rules, moves, Number(run.seconds)) && rules.replay(seedOf(run.run_id), Number(run.level), moves);
      if (real && !levels.includes(Number(run.level))) seen = rules.prize || 1;
    } else seen = Math.max(seen, believable(run.game, points, Number(run.seconds)));
    // A run whose points already filled the meter gives no more, also when the player's tier went up.
    const added = Number(run.closed) ? 0 : Math.min(seen - Number(run.seen_points), before.left);
    await conn.query('UPDATE mini_game_runs SET seen_points = ?, earned_points = earned_points + ?, ended = ? WHERE id = ?', [seen, added, ended ? 1 : 0, run.id]);
    const week = added ? await readStanding(conn, gameRoomId, phone, settings.limits, run.week) : before;
    const levels = most && await readLevels(conn, gameRoomId, phone, run.game, run.week);
    await conn.commit();
    return res.json({ success: true, added, runPoints: Number(run.earned_points) + added, week, ...(most && { levels }) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save free game points', error);
  } finally {
    conn.release();
  }
});

// The full meter goes into the balance, once.
router.post('/claim', requireCustomerAuth, async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const phone = req.customerPhone;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const stop = async (...problem) => { await conn.rollback(); return refuse(res, ...problem); };
    if (!(await isApproved(conn, gameRoomId, phone, true))) return await stop(403, 'NOT_APPROVED', 'You can claim points once your account is approved.');
    const settings = await getSettings(conn, gameRoomId);
    const week = thisWeek();
    // Fills the meter first, should this be the moment it became full. Points won before the games were switched off stay claimable.
    await readStanding(conn, gameRoomId, phone, settings.limits, week);
    const { ready } = await readMeter(conn, gameRoomId, phone, week);
    if (!ready) return await stop(409, 'NOT_FULL', 'Win all your points of this week first. Then you can claim them.');
    const bonus = await bonusStatus(conn, phone, gameRoomId);
    const refused = refusal(bonus) || (bonus.leftPoints !== null && bonus.leftPoints < ready ? refusal({ ...bonus, leftPoints: 0 }) : null);
    if (refused) return await stop(409, refused.code, `${refused.message} Your ${ready.toLocaleString('en-US')} points stay here until then.`);
    await conn.query(
      `UPDATE mini_game_runs SET claimed_at = NOW(), ended = 1 WHERE game_room_id = ? AND phone = ? AND full_at IS NOT NULL AND claimed_at IS NULL
         AND created_at > ${leftSql('left_at', 'mini_game_runs.phone', 'mini_game_runs.game_room_id')}`, [gameRoomId, phone]);
    await conn.query('INSERT INTO mini_game_runs (run_id, game_room_id, phone, game, week_start, points, ended, full_at, claimed_at) VALUES (?, ?, ?, ?, ?, ?, 1, NOW(), NOW())', [crypto.randomUUID(), gameRoomId, phone, CLAIM, week, ready]);
    const now = await readStanding(conn, gameRoomId, phone, settings.limits, week);
    await conn.commit();
    return res.json({ success: true, claimed: ready, week: settings.enabled ? now : null });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'claim free game points', error);
  } finally {
    conn.release();
  }
});

router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const week = thisWeek();
    const [settings, { pointsPerDollar }, [players]] = await Promise.all([
      getSettings(db, gameRoomId), loadConfig(db, gameRoomId),
      db.query(
        `SELECT r.phone, MAX(a.name) AS name, SUM(r.earned_points) AS points, SUM(IF(r.claimed_at IS NULL, 0, r.earned_points)) AS claimed FROM mini_game_runs r
         LEFT JOIN applications a ON a.phone = r.phone AND a.game_room_id = r.game_room_id
         WHERE r.game_room_id = ? AND r.week_start = ? GROUP BY r.phone HAVING points > 0 ORDER BY points DESC, r.phone`,
        [gameRoomId, week],
      ),
    ]);
    return res.json({
      success: true, ...settings, pointsPerDollar,
      week: {
        from: week, to: addDays(week, 6), players: players.length, points: players.reduce((sum, row) => sum + Number(row.points), 0),
        claimed: players.reduce((sum, row) => sum + Number(row.claimed), 0),
        top: players.slice(0, 5).map((row) => ({ phone: row.phone, name: row.name || 'Player', points: Number(row.points), claimed: Number(row.claimed) > 0 })),
      },
    });
  } catch (error) {
    return serverError(res, 'load free games settings', error);
  }
});

router.put('/settings', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const { enabled, limits, error: problem } = readSettings(req.body);
  if (problem) return refuse(res, 400, 'VALIDATION_ERROR', problem);
  const gameRoomId = requestRoomId(req);
  const actor = String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await getSettings(conn, gameRoomId, true);
    await conn.query(
      `INSERT INTO mini_game_settings (game_room_id, enabled, limits, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), limits = VALUES(limits), updated_by = VALUES(updated_by)`,
      [gameRoomId, enabled ? 1 : 0, JSON.stringify(limits), actor],
    );
    await writeAuditLog(req.user, before.enabled === enabled ? 'free_games_updated' : enabled ? 'free_games_points_started' : 'free_games_points_stopped', 'settings', 'free_games', {
      before: { enabled: before.enabled, ...before.limits }, after: { enabled, ...limits },
    }, conn);
    await conn.commit();
    return res.json({ success: true, enabled, limits, updatedBy: actor });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save free games settings', error);
  } finally {
    conn.release();
  }
});

const gameName = (game) => (game === CLAIM ? 'the mini games' : GAMES[game]?.name || 'Free game');

module.exports = { router, CLAIM, DEFAULT_LIMITS, GAMES, believable, gameName, perkPopWon, readSettings, seedOf, standing, weekStart, weekday };

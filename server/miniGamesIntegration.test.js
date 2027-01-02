// End to end on a real, empty database: only runs with GAMES_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.GAMES_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Free games: points are counted by the server, up to the week’s limit', { skip: !ready && 'needs GAMES_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'games-integration-secret';
  const db = require('./db');
  const bonusRules = require('./bonusRules');
  const readPlayer = bonusRules.readPlayer;
  let player = { loaded: 25, byHand: false, tier: 'Silver', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 100 };
  bonusRules.readPlayer = async () => player;
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { getPointsSummary } = require('./gameCredit');
  const { DEFAULT_LIMITS, weekStart } = require('./miniGames');
  const { addDays, easternDateString } = require('./easternTime');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  await resetSignupState();
  await db.query('DELETE FROM mini_game_runs');
  await db.query('DELETE FROM mini_game_settings');
  const supervisor = async (name, master) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', 'IT Super', 1, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master)", [name, `${name}@example.test`, master]);
    return signSupervisorToken({ id: (await one('SELECT id FROM supervisors WHERE username = ?', [name])).id, username: name, name: 'IT Super', gameRoomId: 1 });
  };
  const [master, other] = [await supervisor('it-games', 1), await supervisor('it-games-other', 0)];
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const phones = ['12125550410', '12125550411', '12125550412'];
  for (const phone of phones) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode: room.room_code, name: 'Games Player', phone, email: `g${phone}@example.test`, password: 'TestOnly123', playerMobileId: `G-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const [mine, theirs, popper] = phones.map((phone) => signCustomerToken(phone, 1));
  const begin = async (game = 'knockout-kang', token = mine) => (await call('POST', 'mini-games/runs', token, { game })).body;
  const report = (run, body, token = mine) => call('PUT', `mini-games/runs/${run}`, token, body);
  // As if the run had begun `seconds` ago.
  const age = (run, seconds) => db.query('UPDATE mini_game_runs SET created_at = created_at - INTERVAL ? SECOND WHERE run_id = ?', [seconds, run]);

  // Off: practice only.
  assert.equal((await call('GET', 'mini-games/me', mine)).body.week, null);
  assert.deepEqual([(await begin()).run, (await begin()).week], [null, null]);

  // Only the master account changes the settings.
  const on = { enabled: true, limits: DEFAULT_LIMITS };
  assert.equal((await call('PUT', 'mini-games/settings', mine, on)).status, 403);
  assert.equal((await call('GET', 'mini-games/manage', mine)).status, 403);
  assert.equal((await call('PUT', 'mini-games/settings', other, on)).body.code, 'MASTER_ONLY');
  assert.equal((await call('GET', 'mini-games/manage', other)).status, 200);
  assert.equal((await call('PUT', 'mini-games/settings', master, { enabled: true, limits: { Bronze: 5 } })).status, 400);
  assert.equal((await call('PUT', 'mini-games/settings', master, on)).status, 200);
  assert.equal((await call('GET', 'mini-games/me', mine)).body.week.left, 1000);

  {
    // Candy Cartel works like Stella's Magic Rose below: a finished round is 50 points, and only its own spins.
    const Candy = require('./games/candyEngine');
    const sweet = (seed) => {
      const random = Candy.dice(seed);
      let [state, spins] = [Candy.fresh(), ''];
      while (!state.end) {
        const bet = state.paid && state.balance ? [...Candy.BETS].reverse().find((one) => one <= Math.max(1, state.balance / 5)) : 0;
        const power = state.power ? 'boost' : null;
        state = Candy.play({ ...state, ready: 0 }, bet, power, 1, random);
        spins += Candy.letter(bet, power);
      }
      return spins;
    };
    const send = async (run, moves) => (await report(run, { moves, ended: true })).body.added;
    const started = async (game, level) => (await call('POST', 'mini-games/runs', mine, { game, level })).body;
    const candy = await started('candy-cartel');
    assert.equal(await send(candy.run, sweet(candy.seed)), 0, 'too fast');
    for (const wrong of [sweet(candy.seed + 1), sweet(candy.seed).slice(0, -1), 'a'.repeat(300)]) {
      const { run } = await started('candy-cartel');
      await age(run, 3600);
      assert.equal(await send(run, wrong), 0);
    }
    const round = await started('candy-cartel');
    await age(round.run, 3600);
    assert.equal(await send(round.run, sweet(round.seed)), 50);
    assert.deepEqual([(await started('candy-cartel')).run, (await started('candy-cartel')).done], [null, true]);

    // Ring Queenz: a rival beaten gives 10 points, once a week. The server fights the same fight again.
    const Ring = require('./games/ringEngine');
    const fought = (seed, rank) => {
      const fight = Ring.fight(seed, rank);
      const moves = [];
      while (!fight.bout().result) {
        moves.push(Ring.think(fight.bout(), 10, 1, () => 0.5));
        fight.step(moves.at(-1));
      }
      return { moves, won: fight.bout().result === 1 };
    };
    const beat = async (rank) => {
      for (;;) {
        const begun = await started('ring-queenz', rank);
        const { moves, won: really } = fought(begun.seed, rank);
        if (really) return { ...begun, moves };
        await age(begun.run, 600);
        assert.equal(await send(begun.run, moves), 0, 'a lost fight');
      }
    };
    for (const level of [0, 11, 'x', null]) assert.equal((await call('POST', 'mini-games/runs', mine, { game: 'ring-queenz', level })).status, 400);
    const won3 = await beat(3);
    assert.equal(await send(won3.run, won3.moves), 0, 'too fast');
    for (const wrong of [(moves) => moves.slice(0, -1), (moves) => [99, ...moves], (moves) => moves.map(String), (moves) => [14, 14, ...moves], () => [null], () => [[0, 1]], () => 'aaaa']) {
      const begun = await beat(3);
      await age(begun.run, 600);
      assert.equal(await send(begun.run, wrong(begun.moves)), 0, String(wrong));
    }
    const second = await beat(3);
    await age(second.run, 600);
    assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => send(second.run, second.moves))).then((all) => all.sort()), [0, 0, 0, 0, 10]);
    assert.deepEqual([(await started('ring-queenz', 3)).run, (await started('ring-queenz', 3)).levels], [null, [3]]);
    // The moves of one rival say nothing about a stronger one.
    const third = await started('ring-queenz', 9);
    await age(third.run, 600);
    assert.equal(await send(third.run, second.moves), 0);
    assert.equal((await call('GET', 'mini-games/me', mine)).body.week.won, 60);
    await db.query("DELETE FROM mini_game_runs WHERE game IN ('candy-cartel', 'ring-queenz')");
  }

  // Stella's Magic Rose: once a day a finished run is 50 points. The server gives the luck and plays the spins again.
  const Stella = require('./games/stellaEngine');
  const STELLA = 'stellas-magic-rose';
  const rose = async (token = mine, extra = {}) => (await call('POST', 'mini-games/runs', token, { game: STELLA, ...extra })).body;
  const standsAt = async (token = mine) => (await call('GET', `mini-games/levels/${STELLA}`, token)).body;
  // Plays with a fifth of the balance until 500.
  const finished = (seed) => {
    const random = Stella.dice(seed);
    let [state, spins] = [Stella.fresh(), ''];
    while (!state.end) {
      const bet = state.paid ? [...Stella.BETS].reverse().find((one) => one <= Math.max(1, state.balance / 5)) : 0;
      const power = state.power ? 'strike' : null;
      state = Stella.play({ ...state, ready: 0 }, bet, power, 1, random);
      spins += Stella.letter(bet, power);
    }
    return spins;
  };
  assert.equal((await call('GET', `mini-games/levels/${STELLA}`)).status, 401);
  const empty = await standsAt();
  assert.deepEqual([empty.done, empty.run, empty.seed, empty.prize, empty.week.left], [false, null, null, 50, 1000]);
  assert.ok(empty.opensIn > 0 && empty.opensIn <= 25 * 3600000);
  // For practice it is only counted.
  const beside = (await begin()).run;
  const fun = await rose(mine, { practice: true });
  assert.deepEqual([fun.run, Number((await one('SELECT for_points FROM mini_game_plays WHERE play_id = ?', [fun.play])).for_points)], [null, 0]);
  assert.equal(Number((await one('SELECT ended FROM mini_game_runs WHERE run_id = ?', [beside])).ended), 0);
  const day = await rose();
  assert.deepEqual([Boolean(day.run), Number.isInteger(day.seed), day.done, day.prize], [true, true, false, 50]);
  // Another game in between does not end it, and coming back goes on with the same run and the same luck.
  await begin();
  const again = await rose();
  assert.deepEqual([again.run, again.seed, again.play === day.play], [day.run, day.seed, false]);
  assert.deepEqual([(await standsAt()).run, (await standsAt()).seed], [day.run, day.seed]);
  const spins = finished(day.seed);
  const won = (moves, run = day.run, token = mine) => report(run, { moves, ended: true }, token);
  assert.equal((await won(spins, day.run, theirs)).status, 404);
  for (const wrong of ['', 'xyz', 'A', `${spins}!`, 'a'.repeat(2001), { length: 5 }]) assert.equal((await won(wrong)).status, 400, String(wrong).slice(0, 20));
  assert.equal((await report(day.run, { moves: spins, ended: false })).status, 400);
  assert.equal((await report(day.run, { points: 500, ended: false })).body.added, 0);
  // Sent faster than it can be played.
  assert.equal((await won(spins)).body.added, 0);
  // Invented spins, another run's, unfinished ones, one too many, and another game's kind of moves give nothing.
  for (const bad of [finished(day.seed + 1), spins.slice(0, -1), `${spins}a`, 'u'.repeat(50), 'a'.repeat(300), [[0, 1]]]) {
    const run = (await rose()).run;
    await age(run, 3600);
    const answer = await won(bad, run);
    assert.deepEqual([answer.status, answer.body.added], [200, 0], JSON.stringify(bad).slice(0, 40));
  }
  assert.equal((await standsAt()).week.left, 1000);
  // A real one, sent six times at once: 50 points, once.
  const real = await rose();
  const good = finished(real.seed);
  await age(real.run, good.length * 5);
  const prizes = await Promise.all(Array.from({ length: 6 }, () => won(good, real.run)));
  assert.deepEqual(prizes.map((answer) => [answer.status, answer.body.runPoints]), Array(6).fill([200, 50]));
  assert.equal(prizes.reduce((sum, answer) => sum + answer.body.added, 0), 50);
  const today = await standsAt();
  assert.deepEqual([today.done, today.run, today.week.left, today.week.won], [true, null, 950, 50]);
  assert.deepEqual([(await rose()).run, (await rose()).done], [null, true]);
  assert.equal(await points(phones[0]), 0);
  // Tomorrow there is another; next week the same day again.
  const weekday = Number((await one('SELECT level FROM mini_game_runs WHERE run_id = ?', [real.run])).level);
  await db.query('UPDATE mini_game_runs SET level = ? WHERE run_id = ?', [(weekday % 7) + 1, real.run]);
  const tomorrow = await rose();
  assert.ok(tomorrow.run && tomorrow.run !== real.run);
  // A run left for more than about two hours starts again.
  await age(tomorrow.run, 110 * 60);
  assert.notEqual((await rose()).run, tomorrow.run);
  await age(tomorrow.run, 60 * 60);
  assert.equal((await won(finished(tomorrow.seed), tomorrow.run)).body.code, 'RUN_OVER');
  // The rest of the week's limit is all it gives; before the $25 there is nothing to win.
  await call('PUT', 'mini-games/settings', master, { enabled: true, limits: { ...DEFAULT_LIMITS, Silver: 70 } });
  const short = await rose();
  await age(short.run, 3600);
  const rest50 = (await won(finished(short.seed), short.run)).body;
  assert.deepEqual([rest50.added, rest50.week.reason, rest50.week.ready], [20, 'claim', 70]);
  player = { ...player, loaded: 10 };
  const lockedRose = await rose(popper);
  assert.deepEqual([lockedRose.run, lockedRose.done, lockedRose.week.reason], [null, false, 'locked']);
  player = { ...player, loaded: 25 };
  await call('PUT', 'mini-games/settings', master, on);
  await db.query('DELETE FROM mini_game_runs');

  // One point in the game is one point in the meter, not yet in the balance, and the same report twice counts once.
  const before = await points(phones[0]);
  const first = await begin();
  assert.ok(first.run);
  await age(first.run, 90);
  assert.equal((await report(first.run, { points: 7, ended: false })).body.added, 7);
  const same = await Promise.all(Array.from({ length: 6 }, () => report(first.run, { points: 12, ended: false })));
  assert.equal(same.reduce((sum, answer) => sum + answer.body.added, 0), 5);
  const last = (await report(first.run, { points: 12, ended: true })).body;
  assert.deepEqual([last.added, last.runPoints, last.week.won, last.week.left], [0, 12, 12, 988]);
  assert.equal(await points(phones[0]), before);
  const claim = (token = mine) => call('POST', 'mini-games/claim', token);
  assert.deepEqual([(await claim()).body.code, (await call('POST', 'mini-games/claim', master)).status], ['NOT_FULL', 403]);
  assert.equal((await report(first.run, { points: 20, ended: true })).body.code, 'RUN_OVER');

  // Cheating: too fast, too many, wrong numbers, somebody else's run, two runs at once.
  const fast = await begin('gorilla-smash');
  assert.equal((await report(fast.run, { points: 50, ended: false })).body.added, 0);
  await age(fast.run, 45);
  assert.equal((await report(fast.run, { points: 1000, ended: false })).body.added, 10);
  for (const wrong of [{ points: -5, ended: true }, { points: 1.5, ended: true }, { points: '50', ended: true }, { points: 1e9, ended: true }, { points: 5 }]) {
    assert.equal((await report(fast.run, wrong)).status, 400, JSON.stringify(wrong));
  }
  assert.equal((await report(fast.run, { points: 50, ended: true }, theirs)).status, 404);
  assert.equal((await call('POST', 'mini-games/runs', mine, { game: 'constructor' })).status, 400);
  const second = await begin();
  assert.equal((await report(fast.run, { points: 50, ended: true })).body.code, 'RUN_OVER');
  await age(second.run, 3 * 3600);
  assert.equal((await report(second.run, { points: 20, ended: true })).body.code, 'RUN_OVER');

  // The week's limit holds for all games together; a higher tier has more; next week starts again.
  await call('PUT', 'mini-games/settings', master, { enabled: true, limits: { ...DEFAULT_LIMITS, Silver: 30 } });
  const nearly = await begin();
  assert.equal(nearly.week.left, 8);
  await age(nearly.run, 90);
  const capped = (await report(nearly.run, { points: 20, ended: true })).body;
  assert.deepEqual([capped.added, capped.week.left, capped.week.reason, capped.week.ready], [8, 0, 'claim', 30]);
  assert.equal((await begin()).run, null);
  // The full meter is claimed once, however often the button is pressed.
  const claims = await Promise.all(Array.from({ length: 5 }, () => claim()));
  assert.deepEqual(claims.map((answer) => answer.status).sort(), [200, 409, 409, 409, 409]);
  assert.equal(await points(phones[0]), before + 30);
  const { week: after, leaders } = (await call('GET', 'mini-games/me', mine)).body;
  const leads = Object.values(leaders);
  assert.equal(leads.reduce((sum, { points: won }) => sum + won, 0), 30);
  for (const lead of leads) assert.deepEqual([Object.keys(lead), / /.test(lead.name)], [['name', 'points'], false], 'a first name or nickname and the points, nothing else');
  assert.deepEqual([after.reason, after.won, after.ready], ['week', 30, 0]);
  player = { ...player, tier: 'Gold' };
  const higher = await begin();
  assert.deepEqual([higher.week.left, higher.week.target, higher.week.won], [1470, 1500, 30]);
  await age(higher.run, 90);
  await report(higher.run, { points: 9, ended: false });
  player = { ...player, tier: 'Silver' };
  await db.query('UPDATE mini_game_runs SET week_start = ?', [addDays(weekStart(easternDateString()), -7)]);
  // A new week: the 9 points that did not fill the meter are gone, and a game from last week gives nothing.
  assert.equal((await report(higher.run, { points: 20, ended: true })).body.code, 'NEW_WEEK');
  const fresh = await begin();
  assert.deepEqual([fresh.week.left, fresh.week.won, fresh.week.ready], [30, 0, 0]);
  assert.equal((await claim()).body.code, 'NOT_FULL');
  // Full on Sunday, claimed on Tuesday: it is still theirs.
  await age(fresh.run, 90); await report(fresh.run, { points: 20, ended: true });
  const rest = await begin(); await age(rest.run, 90);
  assert.equal((await report(rest.run, { points: 20, ended: true })).body.week.ready, 30);
  await db.query('UPDATE mini_game_runs SET week_start = ?', [addDays(weekStart(easternDateString()), -7)]);
  const later = (await call('GET', 'mini-games/me', mine)).body.week;
  assert.deepEqual([later.ready, later.won, later.left], [30, 0, 30]);
  // The rules for everything free still come first, and the points wait.
  player = { ...player, tier: 'Bronze', usedPoints: 2480 };
  const waits = await claim();
  assert.deepEqual([waits.status, waits.body.code], [409, 'BONUS_LIMIT']);
  assert.match(waits.body.message, /30 points stay here/);
  player = { ...player, tier: 'Silver', usedPoints: 0 };
  assert.deepEqual([(await claim()).body.claimed, await points(phones[0])], [30, before + 60]);
  await db.query('UPDATE mini_game_runs SET week_start = ?', [addDays(weekStart(easternDateString()), -7)]);

  // Leaving the room after claiming and coming back does not give the same week again; what was in the meter is lost.
  await db.query('UPDATE mini_game_runs SET week_start = ? WHERE claimed_at IS NOT NULL ORDER BY id DESC LIMIT 4', [weekStart(easternDateString())]);
  const [[usedUp]] = await db.query('SELECT SUM(earned_points) AS points FROM mini_game_runs WHERE claimed_at IS NOT NULL AND week_start = ?', [weekStart(easternDateString())]);
  assert.ok(Number(usedUp.points) >= 30);
  await db.query('INSERT INTO player_room_exits (phone, game_room_id, left_at, left_at_utc, left_at_eastern, points_lost) VALUES (?, 1, NOW() + INTERVAL 1 SECOND, UTC_TIMESTAMP(), NOW(), 0)', [phones[0]]);
  await new Promise((done) => setTimeout(done, 1100));
  const back = await begin();
  assert.deepEqual([back.run, back.week.reason, back.week.left], [null, 'week', 0]);
  await db.query('DELETE FROM player_room_exits WHERE phone = ?', [phones[0]]);
  await db.query('UPDATE mini_game_runs SET week_start = ?', [addDays(weekStart(easternDateString()), -7)]);

  // The rules for everything free: the $25 unlock, and Bronze's $25 in 30 days.
  player = { ...player, tier: 'Bronze', loaded: 10 };
  const locked = await begin();
  assert.deepEqual([locked.run, locked.week.reason], [null, 'locked']);
  player = { ...player, loaded: 25, usedPoints: 2497 };
  const little = await begin();
  await age(little.run, 90);
  const small = (await report(little.run, { points: 20, ended: true })).body;
  assert.deepEqual([small.added, small.week.target, small.week.ready], [3, 3, 3]);
  assert.equal((await claim()).body.claimed, 3);
  player = { ...player, usedPoints: 2500 };
  // These points are part of what the real rules count.
  assert.ok((await readPlayer(db, phones[0], 1, new Date())).usedPoints >= 63);

  // The staff see it in the player's history and on their own page.
  const history = (await call('GET', `supervisor/customers/${phones[0]}/mission-rewards`, master)).body;
  assert.ok(history.rewards.some((reward) => reward.description === 'Won in the mini games' && reward.points === 30));
  assert.equal(history.pagination.total, history.rewards.length);
  const manage = (await call('GET', 'mini-games/manage', master)).body;
  assert.deepEqual([manage.week.points, manage.week.claimed, manage.week.players, manage.week.top[0].points], [3, 3, 1, 3]);

  // Perk Pop: a point is given only when the server, playing the moves again on the board it dealt, wins the level itself.
  const PerkPop = require('./games/perkPopEngine');
  player = { ...player, usedPoints: 0 };
  const level = async (number, token = popper) => (await call('POST', 'mini-games/runs', token, { game: 'perk-pop', level: number })).body;
  // Plays by the game's own hints until the level is won. Level 1 always is.
  const winning = (seed, number = 1) => {
    const [game, moves] = [new PerkPop({ seed, level: number }), []];
    while (game.state.status === 'playing') { const { a, b } = game.hint(); game.swap(a, b); moves.push([a, b]); }
    return { moves, won: game.state.status === 'won' };
  };
  for (const wrong of [undefined, null, 0, 13, 1.5, '1', [1]]) assert.equal((await call('POST', 'mini-games/runs', popper, { game: 'perk-pop', level: wrong })).status, 400);
  assert.equal((await call('GET', 'mini-games/levels/knockout-kang', popper)).status, 404);
  assert.equal((await call('GET', 'mini-games/levels/perk-pop')).status, 401);
  let pop = await level(1);
  assert.deepEqual([pop.levels, Number.isInteger(pop.seed)], [[], true]);
  let { moves } = winning(pop.seed);
  const send = async (body, token = popper) => (await report(pop.run, { ended: true, ...body }, token));
  // Right moves sent at once, or by somebody else; points without moves; moves while still playing.
  assert.equal((await send({ moves })).body.added, 0);
  pop = await level(1);
  ({ moves } = winning(pop.seed));
  await age(pop.run, 120);
  assert.equal((await send({ moves }, mine)).status, 404);
  assert.equal((await send({ moves, ended: false })).status, 400);
  assert.equal((await send({ points: 12, ended: false })).body.added, 0);
  for (const bad of [[], 'win', {}, Array(151).fill([0, 1])]) assert.equal((await send({ moves: bad })).status, 400);
  // Moves of another board, half of them, invented ones and nonsense.
  const forged = [winning(pop.seed + 1).moves, moves.slice(0, -1), [[0, 48]], [null], [[1]], [['blast', 99]], [['constructor', 1]], [['__proto__', null]], [[{}, []]], [[-1, 0]], [[1e9, 1e9 + 1]], Array(150).fill(['color', 3])];
  for (const bad of forged) {
    pop = await level(1);
    await age(pop.run, 300);
    const answer = await send({ moves: bad, points: 999 });
    assert.deepEqual([answer.status, answer.body.added, answer.body.levels], [200, 0, []], JSON.stringify(bad).slice(0, 60));
  }
  // A run begun for level 1 cannot be won with level 2's name on it, nor twice, nor in parallel.
  pop = await level(1);
  ({ moves } = winning(pop.seed));
  await age(pop.run, 120);
  const wins = await Promise.all(Array.from({ length: 6 }, () => send({ moves })));
  assert.equal(wins.reduce((sum, answer) => sum + (answer.body.added || 0), 0), 1);
  // Sent again because the answer got lost: told again, and nothing more given.
  assert.deepEqual(wins.map((answer) => [answer.status, answer.body.runPoints]), Array(6).fill([200, 1]));
  assert.deepEqual(wins.find((answer) => answer.body.added).body.levels, [1]);
  assert.equal(wins.find((answer) => answer.body.added).body.week.won, 1);
  // Its point is given: this week the level is only practice. Next week it gives its point again.
  pop = await level(1);
  assert.deepEqual([pop.run, pop.seed, pop.levels], [null, null, [1]]);
  assert.deepEqual((await call('GET', 'mini-games/levels/perk-pop', popper)).body.levels, [1]);
  assert.deepEqual((await call('GET', 'mini-games/levels/perk-pop', mine)).body.levels, []);
  await db.query('UPDATE mini_game_runs SET week_start = week_start - INTERVAL 7 DAY WHERE phone = ?', [phones[2]]);
  assert.ok((await level(1)).run);
  assert.equal(await points(phones[2]), 0);

  // Not approved: nothing to win.
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [phones[1]]);
  assert.ok(!(await call('POST', 'mini-games/runs', theirs, { game: 'knockout-kang' })).body.run);
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phones[1]]);

  // Switched off in the middle of a run: nothing more is given, and what was won stays.
  player = { ...player, usedPoints: 0 };
  const half = await begin();
  await age(half.run, 90);
  const kept = await points(phones[0]);
  await call('PUT', 'mini-games/settings', master, { enabled: false, limits: DEFAULT_LIMITS });
  assert.equal((await report(half.run, { points: 20, ended: true })).body.code, 'GAMES_OFF');
  assert.equal(await points(phones[0]), kept);
});

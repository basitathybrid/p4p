// The Mini Games numbers, end to end on a real database: only runs with GAMENUMBERS_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.GAMENUMBERS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The grandmaster sees which mini game is played most, and nobody else does', { skip: !ready && 'needs GAMENUMBERS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'game-numbers-integration-secret';
  const db = require('./db');
  const bonusRules = require('./bonusRules');
  let loaded = 25;
  bonusRules.readPlayer = async () => ({ loaded, byHand: false, tier: 'Silver', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 100 });
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const { DEFAULT_LIMITS } = require('./miniGames');
  const { addDays, easternDateString, easternIso } = require('./easternTime');
  const empty = async () => {
    for (const table of ['mini_game_plays', 'mini_game_runs']) await db.query(`DELETE FROM ${table}`);
    await db.query("DELETE FROM applications WHERE phone LIKE '1212555097%'");
  };
  await empty();
  await db.query('INSERT INTO mini_game_settings (game_room_id, enabled, limits) VALUES (1, 1, ?) ON DUPLICATE KEY UPDATE enabled = 1, limits = VALUES(limits)', [JSON.stringify(DEFAULT_LIMITS)]);
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'free_games', 1) ON DUPLICATE KEY UPDATE enabled = 1");
  const boss = async (name, master = 0, owner = 0) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, 1, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, master, owner]);
    const [[{ id }]] = await db.query('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id, username: name, name, gameRoomId: 1 });
  };
  const [ordinary, master, owner] = [await boss('gn-plain'), await boss('gn-master', 1), await boss('gn-owner', 1, 1)];
  const [ann, bob] = ['12125550971', '12125550972'];
  for (const [phone, name] of [[ann, 'Ann'], [bob, 'Bob']]) {
    await db.query("INSERT IGNORE INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
    await db.query("INSERT INTO applications (phone, game_room_id, profile_id, name, email, status, submitted_at, signed_up_at_utc) VALUES (?, 1, ?, ?, ?, 'approved', NOW(), UTC_TIMESTAMP())", [phone, `gn-${phone.slice(-4)}`, name, `${phone}@example.test`]);
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await empty();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const numbers = async (query = '?range=today', token = owner) => call('GET', `supervisor/room-numbers/mini-games${query}`, token);
  const [annToken, bobToken] = [signCustomerToken(ann, 1), signCustomerToken(bob, 1)];

  for (const token of [null, ordinary, master, annToken, signBasicUserToken({ id: 1, username: 'x', name: 'x', gameRoomId: 1 })]) assert.ok([401, 403].includes((await numbers('', token)).status));
  const nothing = (await numbers()).body;
  assert.deepEqual([nothing.totals.plays, nothing.games.length, nothing.players, nothing.small.averageSeconds], [{ value: 0, change: null }, 6, [], null]);

  // Real games: for points, of levels, and for practice. Starting again is another game.
  const begin = async (token, body) => (await call('POST', 'mini-games/runs', token, body)).body;
  const kang = await begin(annToken, { game: 'knockout-kang' });
  assert.equal(kang.play, kang.run);
  await begin(annToken, { game: 'knockout-kang' });
  await begin(annToken, { game: 'perk-pop', level: 1 });
  loaded = 0;
  const practice = await begin(bobToken, { game: 'knockout-kang' });
  assert.equal(practice.run, null);
  assert.ok(practice.play);

  // Time: a beat counts what passed, a long silence hardly, and nobody else's game.
  const beat = (id, token) => call('PUT', `mini-games/plays/${id}`, token);
  const wait = (id, seconds) => db.query('UPDATE mini_game_plays SET last_at = last_at - INTERVAL ? SECOND WHERE play_id = ?', [seconds, id]);
  const time = async (id) => (await db.query('SELECT seconds FROM mini_game_plays WHERE play_id = ?', [id]))[0][0].seconds;
  await wait(practice.play, 30);
  assert.equal((await beat(practice.play, annToken)).status, 200);
  assert.equal(await time(practice.play), 0);
  await beat(practice.play, bobToken);
  assert.ok([30, 31].includes(await time(practice.play)));
  await wait(practice.play, 4000);
  await beat(practice.play, bobToken);
  assert.ok([75, 76].includes(await time(practice.play)));
  assert.equal((await beat(practice.play, null)).status, 401);

  // From before: without a time, in its own hour of the day, and in the period before.
  const LOCAL = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';
  const utc = (wall) => new Date(easternIso(wall)).toISOString().slice(0, 19).replace('T', ' ');
  const today = easternDateString();
  let number = 0;
  const earlier = (phone, game, wall) => db.query(`INSERT INTO mini_game_plays (play_id, game_room_id, phone, game, for_points, seconds, started_at, last_at) VALUES (?, 1, ?, ?, 1, NULL, ${LOCAL}, NOW())`, [`gn-${number += 1}`, phone, game, utc(wall)]);
  for (let i = 0; i < 6; i += 1) await earlier(bob, 'gorilla-smash', `${addDays(today, -2)} 20:15:00`);
  await earlier(ann, 'gorilla-smash', `${addDays(today, -8)} 23:59:59`);
  await earlier(ann, 'gorilla-smash', `${addDays(today, -9)} 12:00:00`);
  await db.query(`INSERT INTO mini_game_runs (run_id, game_room_id, phone, game, week_start, points, earned_points, created_at) VALUES ('gn-r1', 1, ?, 'gorilla-smash', ?, 0, 40, ${LOCAL}), ('gn-r2', 1, ?, 'weekly-claim', ?, 500, 0, ${LOCAL})`,
    [bob, today, utc(`${addDays(today, -2)} 20:15:00`), bob, today, utc(`${addDays(today, -1)} 10:00:00`)]);

  const { body } = await numbers('?range=7');
  assert.deepEqual(body.games.map(({ name, plays, players, practice: free, points, change }) => [name, plays, players, free, points, change]), [['Gorilla Smash', 6, 1, 0, 40, 200], ['Knockout Kang', 3, 2, 1, 0, null], ['Perk Pop', 1, 1, 0, 0, null], ...['Stella’s Magic Rose', 'Candy Cartel', 'Ring Queenz'].map((name) => [name, 0, 0, 0, 0, null])]);
  assert.deepEqual([body.totals.plays, body.totals.players, body.totals.points.value], [{ value: 10, change: 400 }, { value: 2, change: 100 }, 40]);
  assert.deepEqual([body.small.perPlayer, body.small.practice, body.small.claimed], [5, 1, 500]);
  // 75 seconds over the four games that have a time.
  assert.ok([75, 76].includes(body.totals.seconds.value) && body.small.averageSeconds === 19 && body.small.timed === 4, JSON.stringify(body.small));
  assert.ok(body.clock[20] >= 6 && body.clock.reduce((total, value) => total + value, 0) === 10);
  assert.deepEqual([body.trends.all.points.length, body.trends['gorilla-smash'].points[4], body.trends['perk-pop'].points[6].amount], [7, { at: addDays(today, -2), amount: 6 }, 1]);
  assert.deepEqual(body.players.map(({ name, plays, favorite, points, phone }) => [name, plays, favorite, points, phone]), [['Bob', 7, 'Gorilla Smash', 40, bob], ['Ann', 3, 'Knockout Kang', 0, ann]]);
  assert.match(body.since, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await numbers('?range=custom&from=2026-02-03&to=2026-02-01')).status, 400);
  assert.equal((await numbers()).body.totals.plays.value, 4);
  // Points and the meter know nothing of this table.
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM mini_game_runs WHERE phone = ? AND points > 0', [ann]))[0][0].n, 0);
  // The ordinary numbers say who is a grandmaster, for the second view.
  assert.deepEqual([(await call('GET', 'supervisor/room-numbers', owner)).body.owner, (await call('GET', 'supervisor/room-numbers', master)).body.owner], [true, false]);
});

// The supervisors' 10-minute strikes, end to end on a real database: only runs with BOSS_STRIKES_IT=1, NODE_ENV=test
// and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.BOSS_STRIKES_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A request that waits 10 minutes gives a strike to the supervisors who are there', { skip: !ready && 'needs BOSS_STRIKES_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'boss-strikes-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { giveSupervisorStrikes, makeOnline, online, AWAY_MS } = require('./supervisorStrikes');
  const requestHours = require('./requestHours');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  const tables = ['supervisor_strikes', 'chat_help_requests', 'game_credit_requests', 'game_account_requests', 'supervisor_rooms', 'notifications', 'applications'];
  const clear = async (names = tables) => { for (const table of names) await run(`DELETE FROM ${table}`); };
  await clear();
  await run('UPDATE supervisors SET is_active = 0');
  await run("UPDATE schema_migrations SET applied_at = DATE_SUB(NOW(), INTERVAL 1 YEAR) WHERE id = '114_supervisor_strikes'");
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1");
  const tuesday = () => new Date('2027-01-05T17:00:00Z');
  requestHours.now = tuesday;
  const boss = async (name, room, master = 0, owner = 0) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, game_room_id = VALUES(game_room_id), is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, room, master, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id: Number(id), name, token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const [ann, ben, helper, master, owner] = [await boss('ss-ann', 1), await boss('ss-ben', 1), await boss('ss-helper', 77), await boss('ss-master', 77, 1), await boss('ss-owner', 1, 1, 1)];
  await run('INSERT INTO supervisor_rooms (supervisor_id, game_room_id) VALUES (?, 1)', [helper.id]);
  await run("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('ss-va', 'ss-va@example.test', 'x', 'ss-va', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const va = signBasicUserToken({ id: (await one("SELECT id FROM basic_users WHERE username = 'ss-va'")).id, username: 'ss-va', name: 'ss-va', gameRoomId: 1 });

  let number = 12125550860;
  const player = async (secondsAgo = 99999, { room = 1, status = 'approved' } = {}) => {
    const phone = String(number += 1);
    await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [phone]);
    await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, ?, 'ss', ?, ?, ?, ?, DATE_SUB(NOW(), INTERVAL ? SECOND))", [phone, room, `Player ${phone.slice(-2)}`, `p${phone}@example.test`, `M${phone}`, status, secondsAgo]);
    return phone;
  };
  const known = await player();
  const other = await player(99999, { room: 77 });
  const ask = {
    credit: async (ago, room = 1) => (await run("INSERT INTO game_credit_requests (customer_phone, game_room_id, amount_dollars, points, points_per_dollar, game_name, game_username, created_at) VALUES (?, ?, 5, 500, 100, 'Golden Dragon', 'x', DATE_SUB(NOW(), INTERVAL ? SECOND))", [room === 1 ? known : other, room, ago])).insertId,
    account: async (ago) => (await run("INSERT INTO game_account_requests (customer_phone, game_room_id, game_name, account_type, full_name, email, contact_phone, created_at) VALUES (?, 1, 'Golden Dragon', 'new', 'x', 'x@example.test', '1', DATE_SUB(NOW(), INTERVAL ? SECOND))", [known, ago])).insertId,
    signup: (ago) => player(ago, { status: 'pending_review' }),
    help: async (ago) => (await run("INSERT INTO chat_help_requests (game_room_id, customer_phone, player_name, asked_by_id, asked_by_name, created_at) VALUES (1, ?, 'Helped Player', 1, 'ss-va', DATE_SUB(NOW(), INTERVAL ? SECOND))", [known, ago])).insertId,
  };
  const here = (...people) => ({ startedAt: 0, there: (id) => people.some((person) => person.id === id) });
  const strikes = async () => (await run('SELECT kind, staff_name AS name FROM supervisor_strikes ORDER BY kind, staff_name')).map((row) => `${row.kind}:${row.name}`);
  const waits = ['supervisor_strikes', 'chat_help_requests', 'game_credit_requests', 'game_account_requests'];
  const fresh = async () => { await clear(waits); await run("DELETE FROM applications WHERE status = 'pending_review'"); };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await clear();
    await db.end();
  });
  const call = async (method, path, token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/supervisor-strikes${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, body: await response.json() };
  };

  // ---------- Who is there (pure) ----------
  const clock = makeOnline(0);
  clock.seen(5, 1000000);
  clock.seen(5, 1000000 + AWAY_MS);
  assert.equal(clock.there(5, 1000000, 1000000 + AWAY_MS), true);
  assert.equal(clock.there(5, 999999, 1000000 + AWAY_MS), false); // came after the request
  assert.equal(clock.there(5, 1000000, 1000001 + 2 * AWAY_MS), false); // gone
  clock.seen(5, 1000000 + 4 * AWAY_MS);
  assert.equal(clock.there(5, 1000000, 1000000 + 4 * AWAY_MS), false); // gone for a while and back

  // ---------- When a strike is given ----------
  for (const kind of ['credit', 'account', 'signup', 'help']) await ask[kind](590);
  assert.equal(await giveSupervisorStrikes({ there: here(ann, ben) }), 0);
  await fresh();
  for (const kind of ['credit', 'account', 'signup', 'help']) await ask[kind](601);
  const all = here(ann, ben, helper, master, owner);
  // Two presses of the clock at once. The assigned helper counts; the other room's master and the grandmaster do not.
  const both = await Promise.all([giveSupervisorStrikes({ there: all }), giveSupervisorStrikes({ there: all })]);
  assert.equal(both[0] + both[1], 12);
  assert.equal(await giveSupervisorStrikes({ there: all }), 0);
  assert.deepEqual(await strikes(), ['account', 'credit', 'help', 'signup'].flatMap((kind) => [ann, ben, helper].map((person) => `${kind}:${person.name}`)));

  // Done in time, taken back by the player, or long ago: nothing. Another room: only who works there.
  await fresh();
  await run("UPDATE game_credit_requests SET status = 'completed', processed_at = NOW() WHERE id = ?", [await ask.credit(605)]);
  await run("UPDATE game_credit_requests SET status = 'cancelled', processed_at = NOW() WHERE id = ?", [await ask.credit(605)]);
  await run("UPDATE chat_help_requests SET status = 'cancelled' WHERE id = ?", [await ask.help(605)]);
  await ask.credit(1300);
  assert.equal(await giveSupervisorStrikes({ there: all }), 0);
  await ask.credit(605, 77);
  await giveSupervisorStrikes({ there: all });
  assert.deepEqual(await strikes(), ['credit:ss-helper', 'credit:ss-master']);

  // Nobody there, and a wait from before the server started.
  await fresh();
  await ask.signup(605);
  assert.equal(await giveSupervisorStrikes({ there: { ...all, startedAt: Date.now() - 300000 } }), 0);
  assert.deepEqual(await strikes(), []);
  assert.equal(await giveSupervisorStrikes({ there: here() }), 0);
  assert.deepEqual(await strikes(), ['signup:']);
  assert.equal(await giveSupervisorStrikes({ there: all }), 0); // it stays "nobody online"

  // In the weekend nights the game room is away for claims and game accounts, not for players and VAs.
  await fresh();
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'weekend_away', 1) ON DUPLICATE KEY UPDATE enabled = 1");
  requestHours.now = () => new Date('2027-01-09T05:00:00Z'); // Saturday, 12 AM Eastern
  for (const kind of ['credit', 'account', 'signup', 'help']) await ask[kind](605);
  await giveSupervisorStrikes({ there: here(ann) });
  assert.deepEqual(await strikes(), ['help:ss-ann', 'signup:ss-ann']);
  requestHours.now = tuesday;

  // ---------- The countdown, which also tells who is there ----------
  await fresh();
  for (const token of [va, signCustomerToken(known, 1)]) for (const path of ['/waiting', '']) assert.ok([401, 403].includes((await call('GET', path, token)).status));
  await ask.credit(450);
  await ask.credit(300);
  await ask.credit(700);
  const soon = (await call('GET', '/waiting', ann.token)).body;
  assert.deepEqual([soon.limit, soon.waiting.length, soon.waiting[0].kind, soon.waiting[0].room], [600, 1, 'credit', '']);
  assert.ok(Math.abs(soon.waiting[0].seconds - 450) < 5);
  assert.notEqual((await call('GET', '/waiting', helper.token)).body.waiting[0].room, '');
  assert.deepEqual([(await call('GET', '/waiting', master.token)).body.waiting, (await call('GET', '/waiting', owner.token)).body.waiting], [[], []]);
  assert.deepEqual([ann, ben, owner].map((person) => online.there(person.id, Date.now() + 1)), [true, false, false]);

  // ---------- What the grandmaster reads ----------
  await fresh();
  const late = await ask.credit(700);
  const call1 = await ask.help(700);
  const waiting = await ask.signup(700);
  await giveSupervisorStrikes({ there: here(ann) });
  await run("UPDATE game_credit_requests SET status = 'completed', processed_at = DATE_ADD(created_at, INTERVAL 660 SECOND) WHERE id = ?", [late]);
  await run("UPDATE game_credit_requests SET status = 'completed', processed_at = DATE_ADD(created_at, INTERVAL 60 SECOND) WHERE id = ?", [await ask.credit(500)]);
  await run("UPDATE chat_help_requests SET status = 'done', finished_at = DATE_ADD(created_at, INTERVAL 690 SECOND) WHERE id = ?", [call1]);
  for (const person of [ann, master]) for (const [method, path] of [['GET', ''], ['DELETE', '/1'], ['POST', '/1']]) assert.equal((await call(method, path, person.token)).status, 403);
  const { body } = await call('GET', '', owner.token);
  const line = (data, name) => data.team.find((row) => row.name === name);
  assert.deepEqual([line(body, 'ss-ann').strikes, line(body, 'ss-ann').kinds, line(body, 'ss-ben').strikes, line(body, 'ss-owner')], [3, { credit: 1, help: 1, signup: 1 }, 0, undefined]);
  assert.deepEqual(body.kinds.map((row) => [row.kind, row.total, row.averageSeconds, row.onTimePercent]).filter((row) => ['credit', 'help'].includes(row[0])), [['credit', 2, 360, 50], ['help', 1, 690, 0]]);
  const named = Object.fromEntries(body.strikes.map((row) => [row.kind, [row.player, row.waitedSeconds]]));
  assert.deepEqual(named, { credit: [`Player ${known.slice(-2)}`, 660], help: ['Helped Player', 690], signup: [`Player ${waiting.slice(-2)}`, null] });
  for (const phone of [known, waiting]) assert.equal(JSON.stringify(body).includes(phone), false);
  assert.deepEqual([(await call('GET', '?only=77', owner.token)).body.strikes.length, (await call('GET', `?person=${ann.id}`, owner.token)).body.strikes.length, (await call('GET', `?person=${ben.id}`, owner.token)).body.strikes.length], [0, 3, 0]);

  // Taken back and put back again.
  const { id } = body.strikes[0];
  assert.equal((await call('DELETE', `/${id}`, owner.token)).status, 200);
  const after = (await call('GET', '', owner.token)).body;
  assert.deepEqual([line(after, 'ss-ann').strikes, after.strikes[0].removedBy], [2, 'ss-owner']);
  assert.equal((await call('POST', `/${id}`, owner.token)).status, 200);
  assert.equal(line((await call('GET', '', owner.token)).body, 'ss-ann').strikes, 3);
  assert.equal((await call('DELETE', '/999999', owner.token)).status, 404);
});

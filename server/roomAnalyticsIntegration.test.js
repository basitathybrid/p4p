// The Analytics numbers, end to end on a real database: only runs with ANALYTICS_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.ANALYTICS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The master sees their own room in numbers, the grandmaster every room', { skip: !ready && 'needs ANALYTICS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'analytics-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const { addDays, easternDateString, easternIso } = require('./easternTime');
  const TABLES = ['transactions', 'daily_spins', 'cashback_deposits', 'birthday_freeplay_grants', 'game_credit_requests', 'promo_awards', 'referrals', 'free_tier_players', 'customer_usage'];
  const empty = async () => { for (const table of TABLES) await db.query(`DELETE FROM ${table}`); await db.query("DELETE FROM applications WHERE phone LIKE '1212555094%' OR game_room_id = 77"); };
  await db.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  await empty();
  await db.query('DELETE FROM applications');
  // $1 is 100 points in room 1 and 1,000 points in the other room.
  for (const [room, rate] of [[1, 100], [77, 1000]]) await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (?, ?) ON DUPLICATE KEY UPDATE points_per_dollar = VALUES(points_per_dollar)', [room, rate]);

  const boss = async (name, room, master = 0, owner = 0) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, room, master, owner]);
    const [[{ id }]] = await db.query('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id, username: name, name, gameRoomId: room });
  };
  const [ordinary, master, otherMaster, owner] = [await boss('an-plain', 1), await boss('an-master', 1, 1), await boss('an-other', 77, 1), await boss('an-owner', 1, 1, 1)];

  const today = easternDateString();
  const day = (back, clock = '00:00:01') => `${addDays(today, -back)} ${clock}`;
  const utc = (wall) => new Date(easternIso(wall)).toISOString().slice(0, 19).replace('T', ' ');
  const LOCAL = 'TIMESTAMPADD(SECOND, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), ?)';
  const player = async (phone, room, name, joined, tier, status = 'approved') => {
    await db.query("INSERT IGNORE INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
    await db.query('INSERT INTO applications (phone, game_room_id, profile_id, name, email, status, submitted_at, signed_up_at_utc) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)', [phone, room, `an-${room}-${phone.slice(-4)}`, name, `${phone}@example.test`, status, utc(joined)]);
    if (tier) await db.query('INSERT INTO customer_usage (phone, game_room_id, reward_tier) VALUES (?, ?, ?)', [phone, room, tier]);
  };
  const [ann, bob, cat, dan] = ['12125550941', '12125550942', '12125550943', '12125550944'];
  await player(ann, 1, 'Ann', day(100), 'Gold');
  await player(bob, 1, 'Bob', day(5), null);
  await player(cat, 1, 'Cat', day(5), null, 'rejected');
  await player(dan, 1, 'Dan', day(5), null, 'pending_review');
  await player(ann, 77, 'Ann', day(100), 'Diamond');

  // Online now: an open app asks for its room's mark. One person in two rooms counts once; the turned away and the
  // staff do not count.
  {
    const online = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => { online.once('listening', resolve); });
    const ask = async (path, token) => { const response = await fetch(`http://127.0.0.1:${online.address().port}/api/${path}`, { headers: { Authorization: `Bearer ${token}` } }); return { status: response.status, body: await response.json() }; };
    for (const token of [signCustomerToken(ann, 1), signCustomerToken(ann, 77), signCustomerToken(bob, 1), master]) assert.equal((await ask('updates', token)).status, 200);
    const look = async (token, room = '') => { const { status, body } = await ask(`supervisor/room-numbers/online${room && `?room=${room}`}`, token); return status === 200 ? [body.online, body.players.map((row) => [row.name, row.tier, row.room, row.phone])] : status; };
    const [[{ name: roomName }]] = await db.query('SELECT name FROM game_rooms WHERE id = 1');
    assert.deepEqual(await look(master), [2, [['Ann', 'Gold', roomName, ann], ['Bob', 'Bronze', roomName, bob]]]);
    assert.deepEqual(await look(otherMaster), [1, [['Ann', 'Diamond', 'Other Room', ann]]]);
    assert.deepEqual((await look(owner))[0], 2);
    assert.deepEqual((await look(owner))[1].filter((row) => row[2] === 'Other Room'), [['Ann', 'Diamond', 'Other Room', null]]);
    assert.deepEqual([await look(master, '77'), await look(master, 'all'), await look(ordinary), await look(signCustomerToken(ann, 1))], [403, 403, 403, 403]);
    online.closeAllConnections();
    await new Promise((resolve) => { online.close(resolve); });
  }

  let number = 0;
  const deposit = (phone, at, amount, { room = 1, status = 'Completed', type = 'send', to = 'Room' } = {}) => db.query(
    'INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [`an-${number += 1}`, phone, type, at, amount, status, to, room, 'payfe'],
  );
  await deposit(ann, day(0), 100);
  await deposit(ann, day(29), 50.25); // the first day of the 30
  await deposit(bob, day(3), 60);
  await deposit(ann, day(30, '23:59:59'), 999); // later in the day than "now" of the period before, or the last second before it
  await deposit(ann, day(59), 70); // the first day of the 30 before
  await deposit(ann, day(60), 500); // too old
  await deposit(ann, day(1), 1000, { status: 'Refunded' });
  await deposit(ann, day(1), 1000, { type: 'buy' });
  await deposit(ann, day(1), 1000, { to: '' });
  await deposit(ann, day(2), 40, { room: 77 });

  const spin = (phone, at, points, room = 1) => db.query(`INSERT INTO daily_spins (game_room_id, phone, spin_day, points, drawn_points, created_at) VALUES (?, ?, ?, ?, ?, ${LOCAL})`, [room, phone, at.slice(0, 10), points, points, utc(at)]);
  await spin(ann, day(2), 300);
  await spin(ann, day(40), 200);
  await spin(ann, day(2), 2000, 77); // $2 there
  const [run] = await db.query("INSERT INTO promo_runs (game_room_id, kind, started_at, versions) VALUES (1, 'happy_hour', NOW(), '[]')");
  for (const [id, status] of [['an-p1', 'given'], ['an-p2', 'removed']]) {
    await db.query(`INSERT INTO promo_awards (game_room_id, run_id, kind, promo_day, transaction_id, phone, deposited_at, deposit, points, status, created_at) VALUES (1, ?, 'happy_hour', ?, ?, ?, ?, 20, 500, ?, ${LOCAL})`, [run.insertId, addDays(today, -3), id, bob, day(3), status, utc(day(3))]);
  }
  await db.query("INSERT INTO referrals (game_room_id, inviter_phone, friend_phone, code, status, joined_at_eastern, joined_at_utc, rewarded_at_utc, inviter_points, friend_points) VALUES (1, ?, ?, 'X', 'rewarded', ?, ?, ?, 400, 100)", [ann, bob, day(5), utc(day(5)), utc(day(3))]);
  await db.query("INSERT INTO cashback_deposits (game_room_id, transaction_id, phone, deposited_at, deposit, amount, parts, rules) VALUES (1, 'an-c1', ?, ?, 100, 3.00, '[]', '{}')", [ann, day(0)]);
  await db.query(`INSERT INTO birthday_freeplay_grants (customer_phone, game_room_id, grant_year, birthday_date, status, amount, given_at) VALUES (?, 1, 2026, ?, 'given', 25, ${LOCAL})`, [bob, addDays(today, -3), utc(day(3))]);
  for (const [status, dollars] of [['completed', 10], ['pending', 50]]) {
    await db.query(`INSERT INTO game_credit_requests (customer_phone, game_room_id, amount_dollars, points, points_per_dollar, game_name, game_username, status, processed_at) VALUES (?, 1, ?, 1000, 100, 'Game', 'ann', ?, ${LOCAL})`, [ann, dollars, status, utc(day(1))]);
  }

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await empty();
    await db.end();
  });
  const ask = async (token, query = '') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/supervisor/room-numbers${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: response.status, body: await response.json() };
  };

  // Only the master account and the grandmaster.
  const [va, playerToken] = [signBasicUserToken({ id: 1, username: 'x', name: 'x', gameRoomId: 1 }), signCustomerToken(ann, 1)];
  assert.equal((await ask(null)).status, 401);
  for (const token of [ordinary, va, playerToken]) assert.ok([401, 403].includes((await ask(token)).status));
  assert.equal((await ask(master, '?room=77')).status, 403);
  assert.equal((await ask(master, '?room=all')).status, 403);
  assert.equal((await ask(owner, '?room=12345')).status, 403);
  assert.equal((await ask(master, '?range=custom&from=2026-01-05&to=2026-01-01')).status, 400);

  const { status, body } = await ask(master);
  assert.equal(status, 200);
  assert.deepEqual([body.room, body.rooms.map((room) => room.id), body.period.days], [1, [1], 30]);
  const values = Object.fromEntries(Object.entries(body.totals).map(([key, figure]) => [key, figure.value]));
  assert.deepEqual(values, { spend: 210.25, active: 2, points: 1300, cashback: 3, rewards: 13, joined: 2, average: 105.13, redeemed: 10 });
  assert.equal(body.totals.spend.change, 200.4); // $210.25 after $70
  assert.equal(body.totals.points.change, 550); // 1,300 after 200
  assert.equal(body.totals.cashback.change, null);
  assert.equal(body.trend.points.length, 30);
  assert.equal(Math.round(body.trend.points.reduce((total, point) => total + point.amount, 0) * 100), 21025);
  assert.deepEqual([body.trend.points[0].amount, body.trend.points[29].amount], [50.25, 100]);
  assert.deepEqual(body.spenders.map(({ name, tier, spend, points }) => [name, tier, spend, points]), [['Ann', 'Gold', 150.25, 700], ['Bob', 'Bronze', 60, 600]]);
  assert.equal(body.spenders[0].phone, ann);
  assert.deepEqual(body.tiers.map(({ tier, members, active, spend }) => [tier, members, active, spend]), [['Diamond', 0, 0, 0], ['Gold', 1, 1, 150.25], ['Silver', 0, 0, 0], ['Bronze', 1, 1, 60]]);
  assert.equal(body.members, 2);
  assert.deepEqual(body.rewards.parts.map(({ key, dollars, points }) => [key, dollars, points]), [['birthday', 25, null], ['happy_hour', 5, 500], ['referrals', 5, 500], ['spin', 3, 300], ['cashback', 3, null]]);
  assert.deepEqual([body.rewards.value, body.rewards.ratio], [41, 19.5]);

  // Today and a day of one's own.
  const now = (await ask(master, '?range=today')).body;
  assert.deepEqual([now.totals.spend.value, now.totals.active.value, now.trend.unit], [100, 1, 'hour']);
  const chosen = (await ask(master, `?range=custom&from=${addDays(today, -30)}&to=${addDays(today, -30)}`)).body;
  assert.equal(chosen.totals.spend.value, 999);

  // The other master only their room; the grandmaster all of them, each person counted once.
  const other = (await ask(otherMaster)).body;
  assert.deepEqual([other.totals.spend.value, other.totals.rewards.value, other.members, other.spenders.length], [40, 2, 1, 1]);
  const all = (await ask(owner)).body;
  assert.ok(all.rooms.length >= 2);
  assert.deepEqual([all.room, all.totals.spend.value, all.totals.active.value, all.totals.points.value, all.totals.rewards.value, all.members], ['all', 250.25, 2, 3300, 15, 3]);
  const [annHere, , annThere] = all.spenders;
  assert.deepEqual([annHere.phone, annThere.phone, annThere.room, annThere.tier], [ann, null, 'Other Room', 'Diamond']);
  assert.equal((await ask(owner, '?room=77')).body.totals.spend.value, 40);
});

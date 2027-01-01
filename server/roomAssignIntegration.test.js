// End to end on a real database: only runs with ASSIGN_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'assign-secret';
const { convert, readIds } = require('./roomAssign');

const ready = process.env.ASSIGN_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('points keep their value in another room, and both IDs are needed', () => {
  assert.deepEqual([convert(1250, 100, 100), convert(1250, 100, 1000), convert(1001, 1000, 100)], [1250, 12500, 101]);
  assert.deepEqual(readIds({ mobileId: ' ann ', playerId: '12' }), { mobileId: 'ann', playerId: '12' });
  assert.deepEqual(readIds({}, { player_mobile_id: 'old', player_id: 7 }), { mobileId: 'old', playerId: '7' });
  for (const body of [{}, { mobileId: 'a' }, { playerId: '1' }, { mobileId: 'a', playerId: 'x1' }, { mobileId: 'a'.repeat(65), playerId: '1' }]) assert.ok(readIds(body).error);
});

test('The grandmaster assigns a game room and deletes the other account', { skip: !ready && 'needs ASSIGN_IT=1 and a *_test database' }, async (t) => {
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { getPointsSummary } = require('./gameCredit');
  const { bonusStatus } = require('./bonusRules');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const PHONES = ['12125550621', '12125550622', '12125550623', '12125550624'];
  const [ann, ben, cat, dan] = PHONES;
  const clean = async () => {
    for (const table of ['manual_points', 'moved_points', 'customer_usage', 'bonus_unlocks', 'player_room_exits']) await run('DELETE FROM ?? WHERE phone IN (?)', [table, PHONES]);
    for (const table of ['game_credit_requests', 'customer_birthdays']) await run('DELETE FROM ?? WHERE customer_phone IN (?)', [table, PHONES]);
    for (const table of ['applications', 'customers']) await run('DELETE FROM ?? WHERE phone IN (?)', [table, PHONES]);
    await run("DELETE FROM supervisors WHERE username LIKE 'assign-it-%'");
  };
  await clean();
  await run("INSERT INTO game_rooms (id, room_code, name) VALUES (94, '7000694', 'Room Four'), (95, '7000695', 'Room Five'), (96, '7000696', 'Room Six') ON DUPLICATE KEY UPDATE is_active = 1");
  await run('REPLACE INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (94, 100), (95, 1000), (96, 100)');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const staff = async (name, columns) => signSupervisorToken({ id: (await run('INSERT INTO supervisors SET ?', [{ full_name: name, username: `assign-it-${name}`, email: `${name}@assign.test`, password_hash: 'x', is_active: 1, game_room_id: 94, ...columns }])).insertId, username: `assign-it-${name}`, gameRoomId: 94 });
  const owner = await staff('owner', { is_platform_owner: 1 });
  const master = await staff('master', { is_master: 1 });
  const login = (phone) => run("INSERT INTO customers (phone, password_hash) VALUES (?, 'keep-me')", [phone]);
  const member = async (phone, room, status = 'approved', more = {}) => {
    await run('INSERT INTO applications SET ?, submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP()', [{ phone, game_room_id: room, profile_id: 'p', name: 'Assign Test', email: 'a@example.test', status, player_id: 1111111, player_mobile_id: `M-${room}`, ...more }]);
    await run('INSERT INTO customer_usage (phone, game_room_id) VALUES (?, ?)', [phone, room]);
  };
  const give = (phone, room, points) => run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (?, ?, ?, '', 'it', UUID())", [room, phone, points]);
  const points = async (phone, room) => (await getPointsSummary(phone, room)).available;
  const assign = (phone, roomId, more = {}, token = owner) => call('POST', `/supervisor/room-assign/${phone}`, token, { roomId, ...more });
  const remove = (phone, roomId, token = owner) => call('DELETE', `/supervisor/room-assign/${phone}/rooms/${roomId}`, token);
  const ids = { mobileId: 'NEW-1', playerId: '9999999' };
  const roomsOf = async (phone) => (await run('SELECT game_room_id AS id, status FROM applications WHERE phone = ? ORDER BY 1', [phone])).map((row) => `${row.id}:${row.status}`);

  // ---------- Only the grandmaster ----------
  await login(ann);
  await member(ann, 94);
  await give(ann, 94, 1250);
  for (const [token, status] of [[master, 403], [signCustomerToken(ann, 94), 403], [null, 401]]) {
    assert.deepEqual([(await call('GET', `/supervisor/room-assign/${ann}`, token)).status, (await assign(ann, 96, ids, token)).status, (await remove(ann, 94, token)).status], [status, status, status]);
  }

  // ---------- Into a room they were never in ----------
  await run("UPDATE customer_usage SET tier_override = 'Gold', tier_override_up = 1, tier_override_by = 'it' WHERE phone = ? AND game_room_id = 94", [ann]);
  await run("INSERT INTO bonus_unlocks (phone, game_room_id, unlocked_by) VALUES (?, 94, 'it')", [ann]);
  await run("INSERT INTO customer_birthdays (customer_phone, game_room_id, date_of_birth, verified_at, verified_by) VALUES (?, 94, '1990-05-05', NOW(), 'it')", [ann]);
  assert.equal((await assign(ann, 95)).body.code, 'VALIDATION_ERROR', 'no IDs');
  assert.equal((await assign(ann, 999, ids)).status, 404);
  assert.equal((await assign('12125559999', 95, ids)).status, 404);
  assert.equal((await remove(ann, 94)).body.code, 'ONLY_ACCOUNT');
  assert.deepEqual(await roomsOf(ann), ['94:approved'], 'a refusal changes nothing');
  const first = await assign(ann, 95, ids);
  assert.deepEqual([first.status, first.body.moved, first.body.tier], [200, 12500, 'Gold'], 'the same $12.50 at ten times the rate');
  assert.deepEqual([await points(ann, 94), await points(ann, 95)], [0, 12500]);
  const [there] = await run('SELECT status, player_mobile_id, player_id, review_reviewer FROM applications WHERE phone = ? AND game_room_id = 95', [ann]);
  assert.deepEqual([there.status, there.player_mobile_id, String(there.player_id), there.review_reviewer], ['approved', 'NEW-1', '9999999', 'assign-it-owner']);
  assert.equal((await run('SELECT password_hash FROM customers WHERE phone = ?', [ann]))[0].password_hash, 'keep-me');
  const bonus = await bonusStatus(db, ann, 95);
  assert.deepEqual([bonus.enough, Boolean(bonus.idCheck)], [true, false], 'unlocked and verified as before');

  // ---------- Again, and twice at once: never counted twice ----------
  await Promise.all([assign(ann, 95), assign(ann, 95)]);
  assert.deepEqual([await points(ann, 94), await points(ann, 95)], [0, 12500]);
  await give(ann, 94, 100);
  const both = await Promise.all([assign(ann, 95), assign(ann, 95)]);
  assert.deepEqual(both.map((item) => item.body.moved).sort((a, b) => a - b), [0, 1000]);
  assert.deepEqual([await points(ann, 94), await points(ann, 95)], [0, 13500]);

  // ---------- Another rate in the room keeps the value ----------
  const ownerIn95 = signSupervisorToken({ id: (await run("SELECT id FROM supervisors WHERE username = 'assign-it-owner'"))[0].id, username: 'assign-it-owner', gameRoomId: 95 });
  const rate = await call('PUT', '/game-credit/config', ownerIn95, { pointsPerDollar: 100, options: [{ amount: 5, active: true }] });
  assert.deepEqual([rate.status, await points(ann, 95)], [200, 1350]);

  // ---------- The other account goes; what moved stays ----------
  const gone = await remove(ann, 94);
  assert.deepEqual([gone.status, gone.body.rooms.filter((room) => room.member).map((room) => room.id)], [200, [95]]);
  assert.deepEqual([await roomsOf(ann), await points(ann, 95)], [['95:approved'], 1350]);
  assert.equal((await remove(ann, 94)).status, 404);
  assert.equal((await remove(ann, 95)).body.code, 'ONLY_ACCOUNT', 'never the last one');
  const again = await assign(ann, 94, ids);
  assert.deepEqual([again.body.moved, await points(ann, 94), await points(ann, 95)], [1350, 1350, 0], 'back again: the same value, and nothing of the past');

  // ---------- In two rooms already; a claim that waits stops everything ----------
  await login(ben);
  await member(ben, 94);
  await member(ben, 96);
  await give(ben, 94, 700);
  await give(ben, 96, 300);
  await run("INSERT INTO game_credit_requests (customer_phone, game_room_id, amount_dollars, points, points_per_dollar, game_name, game_username, status) VALUES (?, 96, 1, 100, 100, 'golden-dragon', 'M-96', 'pending')", [ben]);
  const held = await assign(ben, 94);
  assert.deepEqual([held.status, held.body.code], [409, 'CLAIM_WAITING']);
  assert.match(held.body.message, /Room Six/);
  assert.equal((await remove(ben, 96)).body.code, 'CLAIM_WAITING');
  await run("UPDATE game_credit_requests SET status = 'rejected' WHERE customer_phone = ?", [ben]);
  assert.equal((await assign(ben, 94)).body.moved, 300);
  assert.deepEqual([await points(ben, 94), await points(ben, 96)], [1000, 0]);

  // ---------- Waiting for approval there, and elsewhere ----------
  await login(cat);
  await member(cat, 94, 'pending_review', { player_id: null });
  await member(cat, 96, 'pending_review');
  const waiting = await assign(cat, 94, { playerId: '555' });
  assert.deepEqual([waiting.status, await roomsOf(cat)], [200, ['94:approved', '96:pending_review']]);
  assert.equal((await remove(cat, 96)).status, 200);

  // ---------- Turned down or left there before: in again, without the old points; a frozen room is refused ----------
  await login(dan);
  await member(dan, 94);
  await member(dan, 96, 'rejected', { left_at: new Date() });
  await run('INSERT INTO player_room_exits (phone, game_room_id, left_at, left_at_utc, left_at_eastern, points_lost) VALUES (?, 96, NOW() - INTERVAL 1 DAY, UTC_TIMESTAMP() - INTERVAL 1 DAY, NOW() - INTERVAL 1 DAY, 900)', [dan]);
  await run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key, created_at) VALUES (96, ?, 900, '', 'it', UUID(), NOW() - INTERVAL 2 DAY)", [dan]);
  await give(dan, 94, 50);
  await run('UPDATE game_rooms SET is_active = 0 WHERE id = 96');
  assert.equal((await assign(dan, 96, ids)).body.code, 'ROOM_FROZEN');
  await run('UPDATE game_rooms SET is_active = 1 WHERE id = 96');
  assert.equal((await assign(dan, 96, ids)).status, 200);
  const [{ left }] = await run('SELECT left_at AS `left` FROM applications WHERE phone = ? AND game_room_id = 96', [dan]);
  assert.equal(left, null);
  assert.equal(await points(dan, 96), 50, 'only what moved, not the 900 from before');

  // ---------- The player sees it, the audit log says it ----------
  const [note] = await run("SELECT title, message FROM notifications WHERE recipient_id = ? AND game_room_id = 95 AND event_key LIKE 'room-assigned:%' ORDER BY id LIMIT 1", [ann]);
  assert.match(`${note?.title} ${note?.message}`, /Room Five.*12,500 points are here now/);
});

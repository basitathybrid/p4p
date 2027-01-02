// End to end on a real database: only runs with ONE_ROOM_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.ONE_ROOM_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('One phone number, one account, several game rooms; the grandmaster sees who is in several', { skip: !ready && 'needs ONE_ROOM_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'one-room-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, decideApplication } = require('./signupService');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const PHONES = ['12125550601', '12125550602'];
  const [ann, ben] = PHONES;
  const clean = async () => {
    for (const table of ['applications', 'signup_sessions', 'manual_points', 'customer_usage', 'customers']) await run('DELETE FROM ?? WHERE phone IN (?)', [table, PHONES]);
    await run("DELETE FROM supervisors WHERE username LIKE 'one-room-%'");
  };
  await clean();
  await run("INSERT INTO game_rooms (id, room_code, name) VALUES (91, '7000691', 'One Room'), (92, '7000692', 'Two Room'), (93, '7000693', 'Three Room') ON DUPLICATE KEY UPDATE is_active = 1");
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
  const ask = (phone, roomCode, name = 'One Test') => createSignupSession({ roomCode, name, phone, email: 'one@example.test', password: 'TestOnly123', playerMobileId: 'M-1' });
  const signUp = async (phone, roomCode, name) => verifySignupOtp(phone, (await ask(phone, roomCode, name)).otpCode);
  const roomsOf = async (phone) => (await run("SELECT game_room_id AS id, status FROM applications WHERE phone = ? ORDER BY game_room_id", [phone])).map((row) => `${row.id}:${row.status}`);
  const join = (phone, from, roomCode) => call('POST', '/customer/game-rooms/join', signCustomerToken(phone, from), { roomCode });

  // ---------- A second sign-up form with the same number makes no second account, and says where to go ----------
  assert.equal((await signUp(ann, '7000691', 'Ann One')).success, true);
  const loginOf = async (phone) => (await run('SELECT password_hash FROM customers WHERE phone = ?', [phone]));
  const before = await loginOf(ann);
  for (const status of ['pending_review', 'approved']) {
    await run('UPDATE applications SET status = ?, player_id = 1234567 WHERE phone = ?', [status, ann]);
    const form = await call('POST', '/signup/request', null, { roomCode: '7000692', name: 'Ann One', phone: ann, email: 'one@example.test', password: 'Another123', confirmPassword: 'Another123', playerMobileId: 'M-2' });
    assert.deepEqual([form.status, form.body.code, form.body.gameRoom], [409, 'ACCOUNT_EXISTS', { name: 'Two Room', roomCode: '7000692' }], JSON.stringify(form.body));
    assert.match(form.body.message, /Log in with this number to add Two Room/);
    assert.doesNotMatch(form.body.message, /One Room/, 'it does not say where they play');
  }
  assert.deepEqual(await loginOf(ann), before, 'one login, with the old password');
  assert.deepEqual(await roomsOf(ann), ['91:approved']);

  // ---------- Add Gameroom: a second and a third room under the same number, each approved by its own staff ----------
  const added = await join(ann, 91, '7000692');
  assert.deepEqual([added.status, added.body.gameRoom.status], [201, 'pending_review']);
  assert.equal((await join(ann, 91, '7000692')).body.code, 'ALREADY_PENDING');
  assert.equal((await join(ann, 91, '7000691')).body.code, 'ALREADY_MEMBER');
  const both = await Promise.all([join(ann, 91, '7000693'), join(ann, 91, '7000693')]);
  assert.deepEqual(both.map((item) => item.status).sort(), [201, 409], 'two taps ask once');
  await run("UPDATE applications SET player_id = 2222222, player_mobile_id = 'ANN-92' WHERE phone = ? AND game_room_id = 92", [ann]);
  assert.equal((await decideApplication(ann, 92, 'approved', 'it')).success, true, 'already approved elsewhere is no problem');
  assert.equal((await decideApplication(ann, 93, 'rejected', 'it')).success, true);
  assert.deepEqual(await roomsOf(ann), ['91:approved', '92:approved', '93:rejected']);
  assert.equal((await run('SELECT COUNT(*) AS n FROM customers WHERE phone = ?', [ann]))[0].n, 1);

  // ---------- Turned down everywhere: the sign-up form works again ----------
  await signUp(ben, '7000691', 'Ben Two');
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ?", [ben]);
  assert.equal((await signUp(ben, '7000692', 'Ben Two')).success, true);
  const staffOf = async (name, room, owner) => signSupervisorToken({ id: (await run('INSERT INTO supervisors (full_name, username, email, password_hash, is_platform_owner, is_active, game_room_id) VALUES (?, ?, ?, ?, ?, 1, ?)', [name, `one-room-${name}`, `one-room-${name}@example.test`, 'x', owner, room])).insertId, username: `one-room-${name}`, gameRoomId: room });
  const master = await staffOf('master', 92, 0);
  const owner = await staffOf('owner', 91, 1);

  // ---------- The list: only the grandmaster, only players in several rooms, each room's own numbers ----------
  await run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (91, ?, 300, '', 'it', 'one-room-91'), (92, ?, 1250, '', 'it', 'one-room-92')", [ann, ann]);
  await run('REPLACE INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (91, 100), (92, 100)');
  assert.equal((await call('GET', '/supervisor/inactive-accounts', master)).status, 403);
  assert.equal((await call('GET', '/supervisor/inactive-accounts', signCustomerToken(ann, 91))).status, 403);
  assert.equal((await call('GET', '/supervisor/inactive-accounts')).status, 401);
  const mine = async () => (await call('GET', '/supervisor/inactive-accounts', owner)).body.players.filter((player) => PHONES.includes(player.phone));
  const list = await mine();
  assert.deepEqual(list.map((player) => player.name), ['Ann One']);
  assert.deepEqual(list[0].rooms.map(({ id, name, points, worth, mobileId, playerId, state }) => ({ id, name, points, worth, mobileId, playerId, state })), [
    { id: 91, name: 'One Room', points: 300, worth: 3, mobileId: 'M-1', playerId: '1234567', state: 'active' },
    { id: 92, name: 'Two Room', points: 1250, worth: 12.5, mobileId: 'ANN-92', playerId: '2222222', state: 'active' },
  ]);

  // ---------- Merged by hand: points moved, deleted in the other room ----------
  const given = await call('POST', `/supervisor/manual-points/players/${ann}`, owner, { points: 1250, note: 'Moved', key: 'one-room-moved' });
  assert.deepEqual([given.status, given.body.available], [200, 1550]);
  const ownerIn92 = signSupervisorToken({ id: (await run("SELECT id FROM supervisors WHERE username = 'one-room-owner'"))[0].id, username: 'one-room-owner', gameRoomId: 92 });
  assert.equal((await call('DELETE', `/supervisor/players/${ann}`, ownerIn92)).status, 200);
  assert.deepEqual(await mine(), []);
  assert.deepEqual(await roomsOf(ann), ['91:approved', '93:rejected']);
  assert.equal((await call('GET', `/supervisor/manual-points/players/${ann}`, owner)).body.available, 1550, 'the room they keep has all the points');
  assert.equal((await join(ann, 91, '7000692')).status, 201, 'they may ask to come back');
});

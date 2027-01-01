// End to end on a real database: only runs with ONE_ROOM_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.ONE_ROOM_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('One phone number, one game room; the grandmaster sees who was in several before', { skip: !ready && 'needs ONE_ROOM_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'one-room-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, joinGameRoom, decideApplication } = require('./signupService');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const PHONES = ['12125550601', '12125550602', '12125550603', '12125550604'];
  const [ann, ben, cat, dan] = PHONES;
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

  // ---------- Waiting or approved: no second room, by any way in ----------
  assert.equal((await signUp(ann, '7000691', 'Ann One')).success, true);
  for (const status of ['pending_review', 'approved']) {
    await run('UPDATE applications SET status = ?, player_id = 1234567 WHERE phone = ?', [status, ann]);
    assert.equal((await ask(ann, '7000692')).code, 'ACCOUNT_EXISTS');
    const refused = await join(ann, 91, '7000692');
    assert.deepEqual([refused.status, refused.body.code], [409, 'OTHER_ROOM']);
    assert.doesNotMatch(refused.body.message, /One Room/, 'it does not say which room');
  }
  assert.equal((await join(ann, 91, '7000691')).body.code, 'ALREADY_MEMBER');
  await run('UPDATE game_rooms SET is_active = 0 WHERE id = 91');
  assert.equal((await ask(ann, '7000692')).code, 'ACCOUNT_EXISTS', 'a frozen room still counts');
  await run('UPDATE game_rooms SET is_active = 1 WHERE id = 91');
  assert.deepEqual(await roomsOf(ann), ['91:approved']);

  // ---------- Turned down, or left: another room is fine, but only one ----------
  await signUp(ben, '7000691', 'Ben Two');
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ?", [ben]);
  const two = await Promise.all([joinGameRoom(ben, { roomCode: '7000692' }, 91), joinGameRoom(ben, { roomCode: '7000693' }, 91)]);
  assert.deepEqual(two.map((item) => item.success).sort(), [false, true], 'two rooms at the same moment: one of them');
  await signUp(cat, '7000691', 'Cat Three');
  await run("UPDATE applications SET status = 'rejected', left_at = NOW() WHERE phone = ?", [cat]);
  assert.equal((await signUp(cat, '7000692', 'Cat Three')).success, true);

  // ---------- The code arrives after another room was joined: nothing of the sign-up stays ----------
  await signUp(dan, '7000691', 'Dan Four');
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ?", [dan]);
  const late = await ask(dan, '7000693', 'Dan Four');
  const [{ password_hash: password }] = await run('SELECT password_hash FROM customers WHERE phone = ?', [dan]);
  assert.equal((await joinGameRoom(dan, { roomCode: '7000692' }, 91)).success, true);
  assert.equal((await verifySignupOtp(dan, late.otpCode)).code, 'ACCOUNT_EXISTS');
  assert.equal((await run('SELECT password_hash FROM customers WHERE phone = ?', [dan]))[0].password_hash, password);
  assert.deepEqual(await roomsOf(dan), ['91:rejected', '92:pending_review']);

  // ---------- Waiting in two rooms from before: one of them can approve ----------
  await run("UPDATE applications SET status = 'pending_review', player_id = 7654321, player_mobile_id = 'D' WHERE phone = ?", [dan]);
  const decided = await Promise.all([91, 92].map((room) => decideApplication(dan, room, 'approved', 'it')));
  assert.deepEqual(decided.map((item) => item.code || 'ok').sort(), ['OTHER_ROOM', 'ok']);
  const other = decided.findIndex((item) => !item.success) + 91;
  const staffOf = async (name, room, owner) => signSupervisorToken({ id: (await run('INSERT INTO supervisors (full_name, username, email, password_hash, is_platform_owner, is_active, game_room_id) VALUES (?, ?, ?, ?, ?, 1, ?)', [name, `one-room-${name}`, `one-room-${name}@example.test`, 'x', owner, room])).insertId, username: `one-room-${name}`, gameRoomId: room });
  const master = await staffOf('master', other, 0);
  const owner = await staffOf('owner', 91, 1);
  const refused = await call('POST', `/member-approvals/${dan}/decision?room=${other}`, master, { decision: 'approved' });
  assert.deepEqual([refused.status, refused.body.code], [409, 'OTHER_ROOM']);
  assert.match(refused.body.message, /already approved in another game room/);
  assert.equal((await call('POST', `/member-approvals/${dan}/decision?room=${other}`, master, { decision: 'rejected' })).status, 200);

  // ---------- The list: only the grandmaster, only players in several rooms, each room's own numbers ----------
  await run(`INSERT INTO applications (phone, game_room_id, profile_id, name, email, status, player_id, player_mobile_id, submitted_at, signed_up_at_utc)
    VALUES (?, 92, 'p', 'Ann One', 'one@example.test', 'approved', 2222222, 'ANN-92', NOW(), UTC_TIMESTAMP())`, [ann]);
  await run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (91, ?, 300, '', 'it', 'one-room-91'), (92, ?, 1250, '', 'it', 'one-room-92')", [ann, ann]);
  await run('REPLACE INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (91, 100), (92, 100)');
  assert.equal((await call('GET', '/supervisor/double-accounts', master)).status, 403);
  assert.equal((await call('GET', '/supervisor/double-accounts', signCustomerToken(ann, 91))).status, 403);
  assert.equal((await call('GET', '/supervisor/double-accounts')).status, 401);
  const mine = async () => (await call('GET', '/supervisor/double-accounts', owner)).body.players.filter((player) => PHONES.includes(player.phone));
  const list = await mine();
  assert.deepEqual(list.map((player) => player.name), ['Ann One']);
  assert.deepEqual(list[0].rooms.map(({ id, name, points, worth, mobileId, playerId, waiting }) => ({ id, name, points, worth, mobileId, playerId, waiting })), [
    { id: 91, name: 'One Room', points: 300, worth: 3, mobileId: 'M-1', playerId: '1234567', waiting: false },
    { id: 92, name: 'Two Room', points: 1250, worth: 12.5, mobileId: 'ANN-92', playerId: '2222222', waiting: false },
  ]);

  // ---------- Merged by hand: points moved, deleted in the other room, gone from the list for good ----------
  const given = await call('POST', `/supervisor/manual-points/players/${ann}`, owner, { points: 1250, note: 'Moved', key: 'one-room-moved' });
  assert.deepEqual([given.status, given.body.available], [200, 1550]);
  const ownerIn92 = signSupervisorToken({ id: (await run("SELECT id FROM supervisors WHERE username = 'one-room-owner'"))[0].id, username: 'one-room-owner', gameRoomId: 92 });
  assert.equal((await call('DELETE', `/supervisor/players/${ann}`, ownerIn92)).status, 200);
  assert.deepEqual(await mine(), []);
  assert.deepEqual(await roomsOf(ann), ['91:approved']);
  assert.equal((await call('GET', `/supervisor/manual-points/players/${ann}`, owner)).body.available, 1550, 'the room they keep has all the points');
  assert.equal((await join(ann, 91, '7000692')).body.code, 'OTHER_ROOM', 'and they cannot go back');
});

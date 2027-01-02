// "Request Account" on the sign-up form, up to the staff's answer. Only runs with SIGNUPACC_IT=1,
// NODE_ENV=test and a migrated database named *_test.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.SIGNUPACC_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A new player asks for an account while signing up', { skip: !ready && 'needs SIGNUPACC_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'signup-account-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  await resetSignupState();
  for (const table of ['game_account_requests', 'notifications', 'game_room_features']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-signacc', 'it-signacc@example.test', 'x', 'It', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const staff = signSupervisorToken({ id: (await one("SELECT id FROM supervisors WHERE username = 'it-signacc'")).id, username: 'it-signacc', name: 'It', gameRoomId: 1 });
  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.query('DELETE FROM game_room_features');
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const signUp = async (phone, more) => {
    const created = await createSignupSession({ roomCode, name: 'New Player', phone, email: `n${phone}@example.test`, password: 'TestOnly123', ...more });
    assert.equal(created.success, true);
    return created;
  };
  const requests = async (phone) => (await db.query('SELECT * FROM game_account_requests WHERE customer_phone = ?', [phone]))[0];
  const mobileId = async (phone) => (await one('SELECT player_mobile_id AS id FROM applications WHERE phone = ?', [phone])).id;

  // Nothing is asked until the text code is right, and a typed ID is left out.
  const asker = '12125550771';
  const created = await signUp(asker, { requestAccount: true, playerMobileId: 'x'.repeat(90) });
  assert.equal((await verifySignupOtp(asker, 'wrong!')).success, false);
  assert.equal((await one('SELECT COUNT(*) AS n FROM game_account_requests')).n, 0);
  assert.equal((await verifySignupOtp(asker, created.otpCode)).success, true);
  const [request, ...rest] = await requests(asker);
  assert.equal(rest.length, 0);
  assert.deepEqual([request.game_name, request.account_type, request.status, request.full_name, request.contact_phone, await mobileId(asker)], ['Golden Dragon', 'new', 'pending', 'New Player', asker, '']);
  assert.equal((await one("SELECT message FROM notifications WHERE event_key = ? AND recipient_role = 'supervisor' LIMIT 1", [`game-account:new:${request.id}`])).message, 'New Player asked for a new Golden Dragon account when signing up.');

  // The player sees it waiting; the same request cannot be sent twice.
  const player = signCustomerToken(asker, 1);
  assert.equal((await call('GET', 'game-accounts/me', player)).body.requests[0].status, 'pending');
  assert.equal((await call('POST', 'game-accounts/me/requests', player, { game: 'Golden Dragon', accountType: 'new', fullName: 'New Player', email: 'n@example.test', phone: '2125550771' })).body.code, 'ALREADY_WAITING');

  // The staff see it in their list, and the login they send becomes the player's Mobile ID.
  assert.ok((await call('GET', 'game-accounts/requests', staff)).body.requests.some((row) => row.id === Number(request.id) && row.player.isWaiting));
  assert.equal((await call('POST', `game-accounts/requests/${request.id}/complete`, staff, { mobileId: 'M-120-777-801', password: 'Dr@gon 55' })).status, 200);
  assert.equal(await mobileId(asker), 'M-120-777-801');
  // A typing mistake put right follows; an ID the staff or player typed themselves is never replaced.
  assert.equal((await call('POST', `game-accounts/requests/${request.id}/login`, staff, { mobileId: 'M-120-777-802', password: 'Dr@gon 56' })).status, 200);
  assert.equal(await mobileId(asker), 'M-120-777-802');
  await db.query("UPDATE applications SET player_mobile_id = 'Own Name' WHERE phone = ?", [asker]);
  await call('POST', `game-accounts/requests/${request.id}/login`, staff, { mobileId: 'M-120-777-803', password: 'Dr@gon 57' });
  assert.equal(await mobileId(asker), 'Own Name');

  // Without the button everything is as before; only a real true counts.
  for (const [phone, more, id] of [['12125550772', { playerMobileId: 'Mine' }, 'Mine'], ['12125550773', { requestAccount: 'yes', playerMobileId: '' }, '']]) {
    assert.equal((await verifySignupOtp(phone, (await signUp(phone, more)).otpCode)).success, true);
    assert.deepEqual([(await requests(phone)).length, await mobileId(phone)], [0, id]);
  }
  // Signing up again without the button before the code forgets the earlier tap.
  const changed = '12125550774';
  await signUp(changed, { requestAccount: true });
  await verifySignupOtp(changed, (await signUp(changed, { playerMobileId: 'Found It' })).otpCode);
  assert.deepEqual([(await requests(changed)).length, await mobileId(changed)], [0, 'Found It']);

  // A room that switched the requests off: the form is told, and the sign-up still works.
  assert.equal((await call('GET', `game-rooms/${roomCode}`)).body.gameRoom.accountRequests, true);
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'game_accounts', 0)");
  assert.equal((await call('GET', `game-rooms/${roomCode}`)).body.gameRoom.accountRequests, false);
  const off = '12125550775';
  assert.equal((await verifySignupOtp(off, (await signUp(off, { requestAccount: true })).otpCode)).success, true);
  assert.equal((await requests(off)).length, 0);
});

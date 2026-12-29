// End to end on a real database, with a stand-in for Twilio: only runs with PROBLEMS_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PROBLEMS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Sign Up Problems: who is on the list, for whom, and how they leave it', { skip: !ready && 'needs PROBLEMS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'problems-integration-secret';
  const twilio = require('./services/twilioService');
  const noText = '12125550485';
  twilio.startOtpVerification = async (phone) => { if (phone === noText) throw new Error('carrier refused'); return { ok: true }; };
  twilio.checkOtpVerification = async (phone, code) => ({ ok: code === '123456' });
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken, signBasicUserToken, signCustomerToken } = require('./auth');
  const [left, member, forgot, other] = ['12125550481', '12125550482', '12125550483', '12125550484'];
  const phones = [left, member, forgot, other, noText];
  const clean = async () => {
    for (const table of ['signup_problems', 'signup_sessions', 'applications', 'customers']) await db.query(`DELETE FROM ${table} WHERE phone IN (?)`, [phones]);
    await db.query("DELETE FROM notifications WHERE JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) IN (?)", [phones]);
  };
  await clean();
  await db.query("INSERT INTO game_rooms (room_code, name, is_active) VALUES ('7000481', 'Problem Room', 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const [[home]] = await db.query('SELECT id, room_code FROM game_rooms WHERE id = 1');
  const [[second]] = await db.query("SELECT id, room_code FROM game_rooms WHERE room_code = '7000481'");
  const staffOf = async (room, username) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', 'Problem Staff', ?, 1) ON DUPLICATE KEY UPDATE is_active = 1, game_room_id = VALUES(game_room_id)", [username, `${username}@example.test`, room.id]);
    const [[staff]] = await db.query('SELECT id, full_name AS name, email, username, game_room_id AS gameRoomId FROM supervisors WHERE username = ?', [username]);
    return signSupervisorToken(staff);
  };
  const mine = await staffOf(home, 'it-problems-1');
  const theirs = await staffOf(second, 'it-problems-2');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await clean();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const form = (phone, room = home) => ({ phone, name: 'Test Player', email: 'test@example.test', password: 'long-enough', roomCode: room.room_code });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
  const later = async () => {
    await settle();
    await db.query('UPDATE signup_sessions SET otp_created_at = otp_created_at - INTERVAL 1 HOUR WHERE phone IN (?)', [phones]);
    await db.query('UPDATE signup_problems SET refused_at = refused_at - INTERVAL 1 HOUR, reset_at = reset_at - INTERVAL 1 HOUR, contacted_at = contacted_at - INTERVAL 1 HOUR WHERE phone IN (?)', [phones]);
  };
  const list = async (token = mine) => (await call('GET', 'signup-problems', token)).body.people.filter((person) => phones.includes(person.phone));
  const on = async (phone, token) => (await list(token)).find((person) => person.phone === phone);
  const join = async (phone, room) => {
    const { body } = await call('POST', 'signup/request', null, form(phone, room));
    assert.equal((await call('POST', 'signup/verify', null, { phone, otpCode: '123456', signupKey: body.signupKey })).status, 200);
  };

  // Supervisors only.
  assert.equal((await call('GET', 'signup-problems')).status, 401);
  assert.equal((await call('GET', 'signup-problems', signCustomerToken(member, 1))).status, 403);
  const [[basic]] = await db.query('SELECT id FROM basic_users LIMIT 1');
  if (basic) assert.notEqual((await call('GET', 'signup-problems', signBasicUserToken({ id: basic.id, gameRoomId: 1 }))).status, 200);

  // Left before the code: not at once, then in their own room only, without password or code.
  await call('POST', 'signup/request', null, form(left));
  assert.equal(await on(left), undefined);
  await later();
  assert.deepEqual((await on(left)).events.map((event) => `${event.kind}:${event.reason}`), ['unfinished:no_code']);
  assert.equal(await on(left, theirs), undefined);
  const raw = JSON.stringify((await call('GET', 'signup-problems', mine)).body);
  assert.equal(/password|otp|\$2[aby]\$/.test(raw), false);

  // Another room can neither mark them nor learn that they exist.
  assert.equal((await call('POST', 'signup-problems/contacted', theirs, { phone: left })).status, 404);
  const before = (await call('GET', 'signup-problems/summary', mine)).body.waiting;
  assert.equal((await call('POST', 'signup-problems/contacted', mine, { phone: left })).status, 200);
  assert.equal((await on(left)).contactedBy, 'Problem Staff');
  assert.equal((await call('GET', 'signup-problems/summary', mine)).body.waiting, before - 1);
  await call('POST', 'signup-problems/contacted', mine, { phone: left, contacted: false });
  assert.equal((await on(left)).contacted, false);
  await call('POST', 'signup-problems/contacted', mine, { phone: left });
  // Trying again and leaving again puts them back; finishing takes them off.
  await later();
  await later();
  await call('POST', 'signup/request', null, form(left));
  await db.query('UPDATE signup_sessions SET otp_created_at = NOW() - INTERVAL 30 MINUTE WHERE phone = ?', [left]);
  assert.equal((await on(left)).contacted, false);
  await join(left);
  await later();
  assert.equal(await on(left), undefined);

  // Already has an account: here, and in another room (which is not named).
  await join(member);
  await call('POST', 'signup/request', null, form(member));
  await call('POST', 'signup/request', null, form(member));
  await call('POST', 'signup/request', null, form(member, second));
  await later();
  assert.deepEqual((await on(member)).events.map(({ reason, times }) => [reason, times]), [['has_account', 2]]);
  assert.equal((await on(member, theirs)).events[0].reason, 'has_account_elsewhere');
  assert.equal((await call('POST', 'auth/login', null, { identifier: member, password: 'long-enough' })).status, 200);
  await settle();
  assert.equal(await on(member), undefined, 'signing in solves it');
  assert.equal(await on(member, theirs), undefined);

  // The text could not be sent.
  assert.equal((await call('POST', 'signup/request', null, form(noText))).status, 500);
  await later();
  assert.ok((await on(noText)).events.some((event) => event.reason === 'text_failed'));

  // Forgot password: a wrong code is noted, a new password solves it, an unknown number is not noted.
  await join(forgot, second);
  await call('POST', 'auth/forgot-password/reset', null, { phone: forgot, code: '000000', password: 'new-password-1' });
  await call('POST', 'auth/forgot-password/reset', null, { phone: other, code: '000000', password: 'new-password-1' });
  await later();
  assert.equal((await on(forgot, theirs)).events[0].reason, 'wrong_code');
  assert.equal((await on(forgot, theirs)).name, 'Test Player');
  assert.equal(await on(forgot), undefined);
  assert.equal((await db.query('SELECT 1 FROM signup_problems WHERE phone = ?', [other]))[0].length, 0);
  assert.equal((await call('POST', 'auth/forgot-password/reset', null, { phone: forgot, code: '123456', password: 'new-password-1' })).status, 200);
  await settle();
  assert.equal(await on(forgot, theirs), undefined);
});

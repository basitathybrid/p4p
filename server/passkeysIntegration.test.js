// End to end on a real database: only runs with PASSKEY_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PASSKEY_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Face or fingerprint sign-in, from turning it on to removing it', { skip: !ready && 'needs PASSKEY_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'passkey-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken } = require('./auth');
  const { createSignupSession, verifySignupOtp } = require('./signupService');
  const twilio = require('./services/twilioService');
  twilio.startOtpVerification = async () => ({});
  twilio.checkOtpVerification = async () => ({ ok: true });
  const { phone: device } = require('./passkeyDevice.fixture');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];

  const [ana, ben] = ['12125550501', '12125550502'];
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  await db.query('DELETE FROM player_passkeys');
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'passkey-added:%'");
  for (const phone of [ana, ben]) {
    if (!await one('SELECT phone FROM applications WHERE phone = ?', [phone])) {
      const created = await createSignupSession({ roomCode: room.room_code, name: 'Key Test', phone, email: `k${phone}@example.test`, password: 'TestOnly123', playerMobileId: `M-${phone.slice(-9)}` });
      assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    }
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (method, path, phone, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(phone && { Authorization: `Bearer ${signCustomerToken(phone, 1)}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const question = async (path, phone) => (await call('POST', `${path}/question`, phone)).body.challenge;
  const signIn = async (key, options) => call('POST', '/auth/passkey', null, key.signIn(await question('/auth/passkey'), options));
  const add = async (key, phone, more) => call('POST', '/customer/passkeys', phone, { ...key.add(await question('/customer/passkeys', phone)), device: 'iPhone', ...more });

  // Only signed-in players can turn it on.
  for (const [method, path] of [['GET', ''], ['POST', '/question'], ['POST', ''], ['DELETE', '/1']]) assert.equal((await call(method, `/customer/passkeys${path}`)).status, 401);
  const key = device();
  assert.deepEqual([(await signIn(key)).status, (await signIn(key)).body.code], [401, 'UNKNOWN_PASSKEY']);

  const asked = (await call('POST', '/customer/passkeys/question', ana)).body;
  assert.deepEqual([asked.user.name, asked.user.displayName, asked.algorithms.sort(), asked.have], [ana, 'Key Test', [-257, -7], []]);
  const added = await add(key, ana);
  assert.deepEqual([added.status, added.body.passkeys.map(({ device: name }) => name)], [201, ['iPhone']]);
  assert.equal((await add(key, ben)).body.code, 'ALREADY_ON', 'one key never opens two accounts');
  assert.deepEqual((await call('POST', '/customer/passkeys/question', ana)).body.have, [key.id]);
  assert.equal((await one("SELECT title FROM notifications WHERE recipient_id = ? AND event_key LIKE 'passkey-added:%'", [ana])).title, 'Face or fingerprint sign-in is on');
  // A question asked for one player cannot be answered by another.
  assert.equal((await call('POST', '/customer/passkeys', ben, device().add(await question('/customer/passkeys', ana)))).body.code, 'OLD_QUESTION');

  // The same answer as with the password.
  const byKey = await signIn(key);
  const byPassword = await call('POST', '/auth/login', null, { identifier: ana, password: 'TestOnly123' });
  assert.equal(byKey.status, 200);
  assert.deepEqual({ ...byKey.body, token: '' }, { ...byPassword.body, token: '' });
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/auth/session`, { headers: { Authorization: `Bearer ${byKey.body.token}` } })).status, 200);
  assert.ok((await call('GET', '/customer/passkeys', ana)).body.passkeys[0].lastUsedAt);
  // Sending the same answer a second time opens nothing.
  const answer = key.signIn(await question('/auth/passkey'));
  assert.deepEqual([(await call('POST', '/auth/passkey', null, answer)).status, (await call('POST', '/auth/passkey', null, answer)).body.code], [200, 'OLD_QUESTION']);
  assert.equal((await signIn(key, { origin: 'https://evil.example' })).status, 400);
  assert.equal((await call('POST', '/auth/passkey', null, {})).status, 400);

  // A waiting player can use it as well; one the room turned down gets nowhere.
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [ana]);
  assert.deepEqual([(await signIn(key)).body.status, (await call('GET', '/customer/passkeys', ana)).status], ['pending_review', 200]);
  await db.query("UPDATE applications SET status = 'rejected' WHERE phone = ?", [ana]);
  const { token } = (await signIn(key)).body;
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/auth/session`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [ana]);

  // Nobody removes another player's; ten at most; a new password by text clears them all.
  const { id } = added.body;
  await call('DELETE', `/customer/passkeys/${id}`, ben);
  assert.equal((await signIn(key)).status, 200);
  assert.deepEqual((await call('DELETE', `/customer/passkeys/${id}`, ana)).body.passkeys, []);
  assert.equal((await signIn(key)).body.code, 'UNKNOWN_PASSKEY');
  for (let number = 0; number < 11; number += 1) assert.equal((await add(device(), ana)).status, 201);
  assert.equal((await call('GET', '/customer/passkeys', ana)).body.passkeys.length, 10);
  const last = device();
  await add(last, ben, { device: 'Toaster' });
  assert.equal((await call('GET', '/customer/passkeys', ben)).body.passkeys[0].device, 'Computer');
  assert.equal((await call('POST', '/auth/forgot-password/reset', null, { phone: '2125550501', code: '123456', password: 'TestOnly123' })).status, 200);
  assert.deepEqual([(await call('GET', '/customer/passkeys', ana)).body.passkeys.length, (await signIn(last)).status], [0, 200]);
});

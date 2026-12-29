// End to end on a real database, with a stand-in for Twilio: only runs with SIGNUP_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.SIGNUP_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('a sign-up left before the code can be done again', { skip: !ready && 'needs SIGNUP_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'signup-integration-secret';
  // Before index.js takes them.
  const twilio = require('./services/twilioService');
  const texts = [];
  let waitingCode = true;
  let checks = 0;
  twilio.startOtpVerification = async (phone) => { texts.push(phone); waitingCode = true; return { ok: true, mode: 'fake' }; };
  twilio.checkOtpVerification = async (phone, code) => {
    checks += 1;
    if (!waitingCode) throw Object.assign(new Error('not found'), { status: 404, code: 20404 });
    return { ok: code === '123456' };
  };
  const db = require('./db');
  const { app } = require('./index');
  const phones = ['12125550471', '12125550472', '12125550473', '12125550474'];
  const clean = async () => {
    for (const table of ['signup_sessions', 'applications', 'customers']) await db.query(`DELETE FROM ${table} WHERE phone IN (?)`, [phones]);
    await db.query("DELETE FROM notifications WHERE JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) IN (?)", [phones]);
  };
  await clean();
  const [[room]] = await db.query('SELECT room_code FROM game_rooms WHERE id = 1');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await clean();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const post = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const form = (phone, password) => ({ phone, name: 'Test Player', email: 'test@example.test', password, roomCode: room.room_code });
  const login = (identifier, password) => post('auth/login', { identifier, password });

  // The stuck player: signed up, left, came back days later.
  const [stuck, victim, guesser, late] = phones;
  const first = await post('signup/request', form(stuck, 'first-password'));
  assert.equal(first.status, 200);
  await db.query('UPDATE signup_sessions SET otp_created_at = DATE_SUB(NOW(), INTERVAL 2 DAY) WHERE phone = ?', [stuck]);
  assert.equal((await login(stuck, 'first-password')).body.code, 'SIGNUP_UNFINISHED');
  assert.equal((await login(stuck, 'not-theirs-1')).body.code, 'INVALID_CREDENTIALS', 'nobody else is told');
  const again = await post('signup/request', form(stuck, 'second-password'));
  assert.equal(again.status, 200);
  assert.equal(texts.length, 2);
  const done = await post('signup/verify', { phone: stuck, otpCode: '123456', signupKey: again.body.signupKey });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'pending_review');
  assert.notEqual((await login(stuck, 'second-password')).body.code, 'INVALID_CREDENTIALS');
  assert.equal((await login(stuck, 'first-password')).body.code, 'INVALID_CREDENTIALS');
  assert.equal((await post('signup/request', form(stuck, 'third-password'))).body.code, 'PHONE_EXISTS');

  // Someone else starts a sign-up for the same number: the victim's code must not open it.
  const theirs = (await post('signup/request', form(victim, 'victim-password'))).body;
  const other = (await post('signup/request', form(victim, 'thief-password'))).body;
  const before = checks;
  assert.equal((await post('signup/verify', { phone: victim, otpCode: '123456', signupKey: theirs.signupKey })).body.code, 'SIGNUP_OVER');
  assert.equal((await post('signup/verify', { phone: victim, otpCode: '123456' })).body.code, 'SIGNUP_OVER', 'an old page without a key');
  assert.equal(checks, before, 'the code is not used up');
  assert.equal((await db.query('SELECT 1 FROM customers WHERE phone = ?', [victim]))[0].length, 0);
  assert.equal((await post('signup/resend', { phone: victim, signupKey: theirs.signupKey })).body.code, 'SIGNUP_OVER');

  // Texts are limited, resends included, and a refused one replaces nothing.
  assert.equal((await post('signup/resend', { phone: victim, signupKey: other.signupKey })).status, 200);
  assert.equal((await post('signup/resend', { phone: victim, signupKey: other.signupKey })).status, 200);
  assert.equal((await post('signup/resend', { phone: victim, signupKey: other.signupKey })).status, 429);
  assert.equal((await post('signup/request', form(victim, 'victim-password'))).status, 429);
  assert.equal((await post('signup/verify', { phone: victim, otpCode: '000000', signupKey: other.signupKey })).body.code, 'OTP_INVALID');

  // Starting again gives no extra guesses.
  let key = (await post('signup/request', form(guesser, 'long-enough'))).body.signupKey;
  const guess = () => post('signup/verify', { phone: guesser, otpCode: '000000', signupKey: key });
  assert.equal((await guess()).status, 400);
  assert.equal((await guess()).status, 400);
  key = (await post('signup/request', form(guesser, 'long-enough'))).body.signupKey;
  assert.equal((await guess()).status, 423);
  assert.equal((await post('signup/verify', { phone: guesser, otpCode: '123456', signupKey: key })).status, 423);
  assert.equal((await post('signup/request', form(guesser, 'long-enough'))).body.code, 'SIGNUP_LOCKED');

  // Too late for the code: a new one, for the same sign-up, is enough.
  key = (await post('signup/request', form(late, 'long-enough'))).body.signupKey;
  waitingCode = false;
  assert.equal((await post('signup/verify', { phone: late, otpCode: '123456', signupKey: key })).body.code, 'OTP_EXPIRED');
  await db.query('UPDATE signup_sessions SET otp_created_at = DATE_SUB(NOW(), INTERVAL 25 MINUTE) WHERE phone = ?', [late]);
  assert.equal((await post('signup/resend', { phone: late, signupKey: key })).status, 200);
  const [[session]] = await db.query('SELECT TIMESTAMPDIFF(SECOND, otp_created_at, NOW()) AS age FROM signup_sessions WHERE phone = ?', [late]);
  assert.ok(Number(session.age) < 60);
  assert.equal((await post('signup/verify', { phone: late, otpCode: '123456', signupKey: key })).status, 200);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'password-reset-test-secret';

const twilioService = require('./services/twilioService');
const db = require('./db');
const sent = [];
const checked = [];
let rightCode = '';
let twilioDown = false;
twilioService.startOtpVerification = async (phone) => { sent.push(phone); if (twilioDown) throw new Error('Twilio is away'); return { ok: true }; };
twilioService.checkOtpVerification = async (phone, code) => {
  checked.push([phone, code]);
  if (twilioDown) throw new Error('Twilio is away');
  if (!rightCode) throw Object.assign(new Error('not found'), { status: 404 });
  const ok = code === rightCode;
  if (ok) rightCode = '';
  return { ok };
};
const { app } = require('./index');
const { createLimiter, MAX_CODES, MAX_TRIES, WINDOW_MS } = require('./passwordReset');

const AVA = '19195550147';

const passkeysRemoved = []; // players whose face or fingerprint sign-in was switched off
async function start(t) {
  passkeysRemoved.length = 0;
  const accounts = new Map([[AVA, 'old'], ['19195550148', 'old'], ['19195550149', 'old']]);
  sent.length = 0; checked.length = 0; rightCode = ''; twilioDown = false;
  t.mock.method(console, 'error', () => {});
  t.mock.method(db, 'query', async (sql, params = []) => {
    if (sql.includes('SELECT 1 FROM customers')) return [accounts.has(params[0]) ? [{ 1: 1 }] : []];
    if (sql.includes('UPDATE customers SET password_hash = ? WHERE phone = ?')) { accounts.set(params[1], params[0]); return [{ affectedRows: 1 }]; }
    if (sql.includes('DELETE FROM player_passkeys WHERE phone = ?')) { passkeysRemoved.push(params[0]); return [{ affectedRows: 1 }]; }
    if (sql.includes('UPDATE player_phone_changes')) return [{ affectedRows: 0 }];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/forgot-password/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { accounts, post };
}

test('a player gets a code by text and chooses a new password with it', async (t) => {
  const { accounts, post } = await start(t);
  assert.equal((await post('code', { phone: '9195550147' })).status, 200);
  assert.deepEqual(sent, [AVA]);

  rightCode = '123456';
  const short = await post('reset', { phone: '9195550147', code: '123456', password: 'short' });
  assert.equal(short.body.code, 'INVALID_PASSWORD');
  assert.equal(checked.length, 0, 'a password that is too short does not use up the code');

  const wrong = await post('reset', { phone: '9195550147', code: '999999', password: 'my-new-password' });
  assert.equal(wrong.body.code, 'CODE_INVALID');
  assert.equal(accounts.get(AVA), 'old');

  const right = await post('reset', { phone: '9195550147', code: '123456', password: 'my-new-password' });
  assert.equal(right.status, 200);
  assert.equal(await bcrypt.compare('my-new-password', accounts.get(AVA)), true);
  assert.deepEqual(passkeysRemoved, [AVA], 'only once, and not for the wrong tries before');

  const saved = accounts.get(AVA);
  assert.equal((await post('reset', { phone: '9195550147', code: '123456', password: 'someone-else' })).body.code, 'CODE_INVALID', 'a code works once');
  assert.equal(accounts.get(AVA), saved);
});

test('a number without an account gets the same answers and no text', async (t) => {
  const { accounts, post } = await start(t);
  const known = await post('code', { phone: '9195550148' });
  const unknown = await post('code', { phone: '9195550199' });
  assert.deepEqual(unknown, known);
  assert.deepEqual(sent, ['19195550148']);

  const noCode = await post('reset', { phone: '9195550148', code: '111111', password: 'my-new-password' });
  assert.deepEqual(await post('reset', { phone: '9195550199', code: '111111', password: 'my-new-password' }), noCode);
  // A right code for a phone without an account (from signing up) creates nothing.
  rightCode = '222222';
  assert.deepEqual(await post('reset', { phone: '9195550199', code: '222222', password: 'my-new-password' }), noCode);
  assert.equal(accounts.size, 3);

  for (const phone of ['', '123', '919555014x', null, { a: 1 }]) assert.equal((await post('code', { phone })).body.code, 'INVALID_PHONE');
});

test('texts and wrong codes are limited, with or without an account', async (t) => {
  const { accounts, post } = await start(t);
  for (const phone of ['9195550149', '9195550188']) {
    for (let i = 0; i < MAX_CODES; i += 1) assert.equal((await post('code', { phone })).status, 200);
    // The same number written another way counts as the same number.
    assert.equal((await post('code', { phone: `+1${phone}` })).status, 429);
    rightCode = '123456';
    // All at once, so none can slip past the limit.
    const answers = await Promise.all(Array.from({ length: MAX_TRIES + 3 }, () => post('reset', { phone, code: '000000', password: 'my-new-password' })));
    assert.equal(answers.filter((answer) => answer.status === 429).length, 3);
    const late = await post('reset', { phone, code: '123456', password: 'my-new-password' });
    assert.equal(late.status, 429);
    assert.match(late.body.message, /30 minutes/);
  }
  assert.equal(sent.length, MAX_CODES);
  assert.equal(accounts.get('19195550149'), 'old');
});

test('when Twilio is away the password stays the same', async (t) => {
  const { accounts, post } = await start(t);
  twilioDown = true;
  assert.equal((await post('code', { phone: '9195550147' })).status, 200);
  assert.equal((await post('reset', { phone: '9195550147', code: '123456', password: 'my-new-password' })).status, 500);
  assert.equal(accounts.get(AVA), 'old');
});

test('a limit ends after half an hour', () => {
  let time = 0;
  const limit = createLimiter(1, () => time);
  assert.equal(limit.take('a').ok, true);
  assert.equal(limit.take('a').ok, false);
  assert.equal(limit.take('b').ok, true);
  time = WINDOW_MS;
  assert.equal(limit.take('a').ok, true);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

Object.assign(process.env, { JWT_SECRET: 'password-reset-test-secret', SENDGRID_API_KEY: 'SG.test', SENDGRID_FROM_EMAIL: 'support@example.com' });

const sgMail = require('@sendgrid/mail');
const twilioService = require('./services/twilioService');
const db = require('./db');
const { app } = require('./index');
const { MAX_CODES, MAX_TRIES, EMAIL_CODE_MINUTES } = require('./passwordReset');

test('a code by email changes the password, once, and only for the right account', async (t) => {
  const saved = new Map();
  // phone -> the email on each of the player's game rooms
  const emails = { '19195550147': ['ava@example.com'], '19195550151': ['ben@example.com', 'other@example.com'], '19195550152': [''], '19195550153': ['cat@example.com'], '19195550154': ['dan@example.com'] };
  const sent = [];
  let texts = 0;
  let refused = false;
  t.mock.method(console, 'error', () => {});
  t.mock.method(sgMail, 'setApiKey', () => {});
  t.mock.method(sgMail, 'send', async (mail) => {
    if (refused) throw Object.assign(new Error('no'), { response: { body: { errors: [{ message: 'refused' }] } } });
    sent.push(mail);
  });
  t.mock.method(twilioService, 'startOtpVerification', async () => { texts += 1; });
  t.mock.method(twilioService, 'checkOtpVerification', async () => ({ ok: false }));
  t.mock.method(db, 'query', async (sql, params = []) => {
    if (sql.includes('SELECT DISTINCT LOWER')) return [(emails[params[0]] || []).map((email) => ({ email }))];
    if (sql.includes('SELECT 1 FROM customers')) return [emails[params[0]] ? [{ 1: 1 }] : []];
    if (sql.includes('UPDATE customers SET password_hash')) { saved.set(params[1], params[0]); return [{ affectedRows: 1 }]; }
    if (sql.includes('DELETE FROM player_passkeys WHERE phone = ?')) { return [{ affectedRows: 1 }]; }
    if (sql.includes('UPDATE player_phone_changes')) return [{ affectedRows: 0 }];
    throw new Error(`Unexpected query: ${sql}`);
  });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/forgot-password${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const ask = (phone) => post('/code', { phone, via: 'email' });
  const reset = (phone, code, via = 'email') => post('/reset', { phone, code, via, password: 'my-new-password' });
  const codeIn = (mail) => mail.text.match(/code is (\d{6})\n/)[1];

  const known = await ask('9195550147');
  assert.equal(known.status, 200);
  assert.deepEqual([sent.length, sent[0].to, texts], [1, 'ava@example.com', 0]);
  const code = codeIn(sent[0]);
  assert.ok(sent[0].html.includes(code));

  // No account, no email, or a different email in another game room: the same answer, no email.
  for (const phone of ['9195550199', '9195550151', '9195550152']) assert.deepEqual(await ask(phone), known);
  assert.equal(sent.length, 1);

  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await reset('9195550147', wrong)).body.code, 'CODE_INVALID');
  assert.equal((await reset('9195550153', code)).body.code, 'CODE_INVALID', "another player's code");
  assert.equal((await reset('9195550147', code, 'text')).body.code, 'CODE_INVALID', 'an email code is not a text code');
  assert.equal((await post('/reset', { phone: '9195550147', code, via: 'email', password: 'short' })).body.code, 'INVALID_PASSWORD');
  assert.equal(saved.size, 0);
  const both = await Promise.all([reset('9195550147', code), reset('9195550147', code)]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [200, 400], 'a code works once');
  assert.ok(await bcrypt.compare('my-new-password', saved.get('19195550147')));

  // A new code replaces the last one, and texts and emails share one limit.
  await ask('9195550153');
  await ask('9195550153');
  const [first, second] = sent.slice(-2).map(codeIn);
  if (first !== second) assert.equal((await reset('9195550153', first)).status, 400);
  for (let i = 2; i < MAX_CODES; i += 1) assert.equal((await post('/code', { phone: '9195550153' })).status, 200);
  assert.equal((await ask('9195550153')).status, 429);
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now + EMAIL_CODE_MINUTES * 60 * 1000 + 1000);
  assert.equal((await reset('9195550153', second)).status, 400, 'too old');
  clock.mock.restore();

  await ask('9195550154');
  const dan = codeIn(sent.at(-1));
  for (let i = 0; i < MAX_TRIES; i += 1) assert.equal((await reset('9195550154', dan === '000000' ? '111111' : '000000')).status, 400);
  assert.equal((await reset('9195550154', dan)).status, 429, 'guessing stops');

  refused = true;
  assert.deepEqual(await ask('9195550147'), known, 'a failed email changes nothing');
  assert.equal(saved.size, 1);
  assert.equal((await post('', { email: 'ava@example.com' })).status, 404, 'the old email reset is gone');
});

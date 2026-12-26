const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'password-reset-test-secret';
process.env.SENDGRID_API_KEY = 'SG.test';
process.env.SENDGRID_FROM_EMAIL = 'support@example.com';

const sgMail = require('@sendgrid/mail');
const db = require('./db');
const { app } = require('./index');

test('a forgotten password only changes once the email has been sent', async (t) => {
  const oldHash = await bcrypt.hash('the-old-password', 4);
  let savedHash = oldHash;
  let sent = [];
  let sendFails = false;
  let saveFails = false;

  t.mock.method(console, 'error', () => {});
  t.mock.method(sgMail, 'setApiKey', () => {});
  t.mock.method(sgMail, 'send', async (mail) => {
    assert.equal(savedHash, oldHash, 'the password must not change before the email is sent');
    if (sendFails) {
      const error = new Error('Unauthorized');
      error.response = { body: { errors: [{ message: 'The provided authorization grant is invalid, expired, or revoked' }] } };
      throw error;
    }
    sent.push(mail);
  });
  t.mock.method(db, 'query', async (sql, params = []) => {
    if (sql.includes('INNER JOIN applications')) {
      return [params[0] === 'ava@example.com' ? [{ phone: '19195550147', name: 'Ava', email: 'ava@example.com' }] : []];
    }
    if (sql.includes('UPDATE customers SET password_hash = ? WHERE phone = ?')) {
      if (saveFails) throw new Error('database is away');
      assert.equal(params[1], '19195550147');
      savedHash = params[0];
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const forgot = async (email) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/forgot-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
    });
    return { status: response.status, body: await response.json() };
  };

  sendFails = true;
  const failed = await forgot('ava@example.com');
  assert.equal(failed.status, 500);
  assert.match(failed.body.message, /password has not changed/);
  assert.equal(savedHash, oldHash, 'the old password still works');

  sendFails = false;
  saveFails = true;
  assert.equal((await forgot('ava@example.com')).status, 500);
  assert.equal(savedHash, oldHash);

  saveFails = false;
  sent = [];
  assert.equal((await forgot('nobody@example.com')).status, 200);
  assert.equal(sent.length, 0);
  assert.equal(savedHash, oldHash);

  assert.equal((await forgot('ava@example.com')).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'ava@example.com');
  const temporaryPassword = sent[0].text.match(/sign in:\n\n(\S+)\n/)[1];
  assert.equal(await bcrypt.compare(temporaryPassword, savedHash), true, 'the emailed password works');
  assert.equal(await bcrypt.compare('the-old-password', savedHash), false);
});

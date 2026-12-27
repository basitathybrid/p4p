const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

Object.assign(process.env, { DIDIT_API_KEY: 'sk_test_pretend', DIDIT_WORKFLOW_ID: 'w', DIDIT_WEBHOOK_SECRET: 'pretend-secret' });
const didit = require('./didit');
const { judge, namesMatch } = require('./birthdayIdCheck');
const { validateDob } = require('./birthdayFreeplay');

const sign = (data, secret = 'pretend-secret') => crypto.createHmac('sha256', secret).update(data).digest('hex');
const headers = (values) => (name) => values[name.toLowerCase()];

test('only fresh messages signed with our secret are read', () => {
  const now = Date.now();
  const raw = Buffer.from('{"webhook_type":"status.updated","b":{"z":1,"a":"é"},"a":[2.0]}');
  const at = String(Math.floor(now / 1000));
  const good = { 'x-timestamp': at, 'x-signature': sign(raw) };
  assert.equal(didit.readMessage(raw, headers(good), now).webhook_type, 'status.updated');
  assert.ok(didit.readMessage(raw, headers({ 'x-timestamp': at, 'x-signature-v2': sign('{"a":[2],"b":{"a":"é","z":1},"webhook_type":"status.updated"}') }), now));
  assert.ok(didit.readMessage(raw, headers({ 'x-timestamp': at, 'x-signature-previous': sign(raw) }), now));
  assert.equal(didit.readMessage(raw, headers({ ...good, 'x-signature': sign(raw, 'other') }), now), null);
  assert.equal(didit.readMessage(Buffer.from(`${raw} `), headers({ ...good, 'x-signature': 'short' }), now), null);
  assert.equal(didit.readMessage(raw, headers(good), now + 301000), null, 'an old message cannot be sent again');
  assert.equal(didit.readMessage(raw, headers({ 'x-timestamp': at }), now), null);
  assert.equal(didit.readMessage(Buffer.from('nope'), headers({ 'x-timestamp': at, 'x-signature': sign('nope') }), now), null);
});

test('names match on first and last name', () => {
  assert.ok(namesMatch('José O’Neil', 'JOSE MARIA ONEIL'));
  assert.ok(namesMatch('Ann Lee Smith', 'Smith Ann'));
  assert.ok(!namesMatch('Ann Smith', 'Ann Jones'));
  assert.ok(!namesMatch('Ann', 'Ann Smith'), 'one name is not enough');
  assert.ok(!namesMatch('Ann Smith', ''));
});

test('only a clean result is approved by itself', () => {
  const rules = { validateDob, today: '2026-12-28', rejectReasons: { expired: 'E', unreadable: 'U' } };
  const document = { first_name: 'Ann', last_name: 'Smith', date_of_birth: '1990-02-03', issuing_state: 'USA', document_type: "Driver's License", expiration_date: '2030-01-01', front_image: 'https://x/y.jpg' };
  const of = (status, changes = {}, extra = {}) => judge({ status, id_verifications: [{ ...document, ...changes }], ...extra }, 'Ann Smith', rules);
  assert.deepEqual([of('Approved').action, of('Approved').idType, of('Approved').dob.year], ['approve', 'drivers_license', 1990]);
  assert.equal(of('Approved', { last_name: 'Jones' }).action, 'review');
  assert.equal(of('Approved', { issuing_state: 'ESP' }).action, 'review');
  assert.equal(of('Approved', { expiration_date: '2026-12-27' }).action, 'review');
  assert.equal(of('In Review').action, 'review');
  assert.match(of('Approved', { date_of_birth: '2015-01-01' }).reason, /18/);
  assert.equal(of('Approved', { date_of_birth: '2015-01-01' }).action, 'reject');
  assert.equal(of('Approved', { date_of_birth: null }).reason, 'U');
  assert.equal(of('Declined').action, 'reject');
  assert.equal(of('Declined', { warnings: [{ risk: 'DOCUMENT_EXPIRED' }] }).reason, 'E');
  for (const status of ['Not Started', 'In Progress', 'Resubmitted', 'Abandoned', undefined, 'approved']) assert.equal(of(status).action, 'wait');
  assert.equal(of('Expired').action, 'ended');
  assert.equal(judge({ status: 'Approved' }, 'Ann Smith', rules).action, 'reject', 'nothing on the ID');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

process.env.JWT_SECRET ||= 'passkeys-test-secret';
const { makeQuestion, takeQuestion, checkNewPasskey, checkSignIn } = require('./passkeys');
const { phone, b64, SITE } = require('./passkeyDevice.fixture');

const PHONE = '12125550501';
const refuses = (code, run) => assert.throws(run, (error) => error.code === code || assert.fail(`expected ${code}, got ${error.code || error}`));

test('a question is answered once, in time, and for what it was asked', () => {
  const now = Date.now();
  takeQuestion(makeQuestion('sign-in', '', now), 'sign-in', '', now + 4 * 60_000);
  const once = makeQuestion('sign-in', '', now);
  takeQuestion(once, 'sign-in', '', now);
  refuses('OLD_QUESTION', () => takeQuestion(once, 'sign-in', '', now));
  refuses('OLD_QUESTION', () => takeQuestion(makeQuestion('sign-in', '', now), 'sign-in', '', now + 5 * 60_000));
  refuses('OLD_QUESTION', () => takeQuestion(makeQuestion('add', PHONE, now), 'sign-in', '', now));
  refuses('OLD_QUESTION', () => takeQuestion(makeQuestion('add', PHONE, now), 'add', '12125550502', now));
  const changed = Buffer.from(makeQuestion('sign-in', '', now), 'base64url');
  changed[20] ^= 1;
  for (const bad of ['', null, undefined, 'abc', changed.toString('base64url')]) refuses('OLD_QUESTION', () => takeQuestion(bad, 'sign-in', '', now));
});

for (const rsa of [false, true]) {
  test(`add a passkey and sign in with it (${rsa ? 'RSA' : 'elliptic curve'})`, () => {
    const mine = phone({ rsa });
    const added = checkNewPasskey(mine.add(makeQuestion('add', PHONE)), PHONE);
    assert.deepEqual([added.id, added.site, added.count], [mine.id, 'app.play4perks.com', 0]);
    assert.equal(checkSignIn(mine.signIn(makeQuestion('sign-in')), added), 0);
    assert.equal(checkSignIn(mine.signIn(makeQuestion('sign-in'), { count: 7 }), added), 7);
    refuses('COPIED_KEY', () => checkSignIn(mine.signIn(makeQuestion('sign-in'), { count: 7 }), { ...added, count: 7 }));
    refuses('COPIED_KEY', () => checkSignIn(mine.signIn(makeQuestion('sign-in')), { ...added, count: 7 }));
    refuses('WRONG_SIGNATURE', () => checkSignIn({ ...phone({ rsa }).signIn(makeQuestion('sign-in')), id: mine.id }, added));
  });
}

test('what must be refused', () => {
  const mine = phone();
  const added = checkNewPasskey(mine.add(makeQuestion('add', PHONE)), PHONE);
  const signIn = (options, change) => () => checkSignIn({ ...mine.signIn(makeQuestion('sign-in'), options), ...change }, added);
  // Another website, also one that only looks like ours, and one of our own that is not this one.
  for (const origin of ['https://evil.example', 'https://app.play4perks.com.evil.example', 'http://app.play4perks.com', 'https://xapp.play4perks.com', 'https://devapp.play4perks.com', 'http://localhost:5174']) {
    refuses('WRONG_SITE', signIn({ origin }));
    refuses('WRONG_SITE', signIn({ origin, site: SITE }));
  }
  refuses('WRONG_SITE', signIn({ site: 'https://evil.example' }));
  refuses('WRONG_SITE', signIn({ type: 'webauthn.create' }));
  refuses('WRONG_SITE', signIn({ more: { crossOrigin: true } }));
  refuses('NOT_VERIFIED', signIn({ flags: 0x01 }), 'only a tap, no face or finger');
  refuses('NOT_VERIFIED', signIn({ flags: 0x04 }));
  refuses('WRONG_SIGNATURE', signIn({}, { signature: b64(crypto.randomBytes(70)) }));
  // A signed answer whose words were changed afterwards.
  const other = mine.signIn(makeQuestion('sign-in'));
  refuses('WRONG_SIGNATURE', signIn({}, { clientData: other.clientData }));
  for (const change of [{ signature: '' }, { signature: 5 }, { deviceData: 'AA' }, { clientData: b64('no') }, { clientData: b64('null') }, { clientData: '***' }]) assert.throws(signIn({}, change), (error) => Boolean(error.code));

  const add = (options, change) => () => checkNewPasskey({ ...phone().add(makeQuestion('add', PHONE), options), ...change }, PHONE);
  refuses('WRONG_SITE', add({ origin: 'https://evil.example' }));
  refuses('NOT_VERIFIED', add({ flags: 0x41 }));
  refuses('MALFORMED', add({ flags: 0x05 }));
  refuses('MALFORMED', add({}, { id: mine.id }));
  refuses('MALFORMED', add({}, { algorithm: -257 }));
  refuses('MALFORMED', add({}, { algorithm: 'constructor' }));
  refuses('MALFORMED', add({}, { publicKey: b64('no key') }));
  const weak = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' });
  refuses('MALFORMED', add({}, { algorithm: -257, publicKey: b64(weak) }));
  refuses('OLD_QUESTION', () => checkNewPasskey(phone().add(makeQuestion('add', '12125550502')), PHONE));
  assert.throws(() => checkNewPasskey(undefined, PHONE), (error) => error.code === 'MALFORMED');
});

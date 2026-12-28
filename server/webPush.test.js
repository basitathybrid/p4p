const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const webPush = require('./webPush');

test('Encrypts exactly like the example in RFC 8291', () => {
  const body = webPush.encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('Signs for the message server with our key', () => {
  const keys = webPush.createKeys();
  Object.assign(process.env, { PUSH_PUBLIC_KEY: keys.publicKey, PUSH_PRIVATE_KEY: keys.privateKey });
  assert.ok(webPush.isReady());
  const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(webPush.signature('https://web.push.apple.com/abc'));
  assert.equal(key, keys.publicKey);
  const [head, claims, mark] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://web.push.apple.com');
  const point = Buffer.from(keys.publicKey, 'base64url');
  const publicKey = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(mark, 'base64url')));
});

test('Only the browser makers’ message servers are called', () => {
  for (const address of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/Q', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-par02p.notify.windows.com/w/?token=a']) assert.ok(webPush.isPushAddress(address), address);
  for (const address of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://127.0.0.1/a', 'https://169.254.169.254/latest', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/', 'https://a@fcm.googleapis.com/', 'https://evilpush.apple.com/', '', null, 'x']) assert.ok(!webPush.isPushAddress(address), String(address));
});

test('Refuses device keys that are not real', () => {
  const device = webPush.createKeys().publicKey;
  const auth = crypto.randomBytes(16).toString('base64url');
  assert.ok(webPush.areDeviceKeys(device, auth));
  assert.ok(!webPush.areDeviceKeys(device, 'short'));
  assert.ok(!webPush.areDeviceKeys(Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'), auth));
  assert.ok(!webPush.areDeviceKeys(undefined, auth));
});

test('The keys are added to .env once, and never shown', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'push-')), '.env');
  fs.writeFileSync(file, 'PORT=5000');
  const run = () => execFileSync(process.execPath, [path.join(__dirname, 'scripts/addPushKeys.js'), file], { encoding: 'utf8' });
  const shown = run();
  const first = fs.readFileSync(file, 'utf8');
  assert.match(first, /^PORT=5000\nPUSH_PUBLIC_KEY=[\w-]{87}\nPUSH_PRIVATE_KEY=[\w-]{43}\n$/);
  assert.ok(!shown.includes(/PRIVATE_KEY=(.+)/.exec(first)[1]));
  run();
  assert.equal(fs.readFileSync(file, 'utf8'), first);
});

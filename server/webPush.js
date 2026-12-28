// Sends one message to one phone or computer through its browser maker (Google, Apple, Mozilla or
// Microsoft), as the Web Push standards describe: the text is encrypted for that device alone
// (RFC 8291) and the request is signed with our own key pair (RFC 8292). Node's own crypto does all
// of it, so there is no extra package on the servers.
//
// It is on when PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY are set (scripts/addPushKeys.js makes them).
const crypto = require('crypto');

const setting = (name) => String(process.env[name] || '').trim();
const publicKey = () => setting('PUSH_PUBLIC_KEY');
const isReady = () => Boolean(publicKey() && setting('PUSH_PRIVATE_KEY'));

const decode = (text) => Buffer.from(String(text || ''), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

function createKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const privateKey = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}

// The address comes from the player's browser, and our server calls it: only the browser makers'
// own message servers are allowed, never an address of our own network.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, /^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/];

function isPushAddress(value) {
  if (typeof value !== 'string' || value.length > 1000) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && PUSH_HOSTS.some((host) => host.test(url.hostname));
}

// The device's own keys: a point on the P-256 curve and a 16-byte secret.
function areDeviceKeys(p256dh, auth) {
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || decode(auth).length !== 16) return false;
  const point = decode(p256dh);
  if (point.length !== 65 || point[0] !== 4) return false;
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    ecdh.computeSecret(point);
    return true;
  } catch { return false; }
}

// `fixed` ({ privateKey, salt }) is only for the test with the standard's own example.
function encrypt(text, { p256dh, auth }, fixed = {}) {
  const device = decode(p256dh);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(decode(fixed.privateKey)); else ecdh.generateKeys();
  const own = ecdh.getPublicKey();
  const salt = fixed.salt ? decode(fixed.salt) : crypto.randomBytes(16);
  const secret = hmac(hmac(decode(auth), ecdh.computeSecret(device)), Buffer.concat([Buffer.from('WebPush: info\0'), device, own, Buffer.from([1])]));
  const base = hmac(salt, secret);
  const key = hmac(base, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(base, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([own.length]), own, body]);
}

function signature(address, now = Date.now()) {
  const point = decode(publicKey());
  const key = crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url'), d: setting('PUSH_PRIVATE_KEY') },
  });
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(address).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://app.play4perks.com' })}`;
  return `vapid t=${text}.${crypto.sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${publicKey()}`;
}

// 'sent', 'gone' (the player removed the app or took the permission back) or 'failed'.
async function send({ endpoint, p256dh, auth }, message, { seconds = 12 * 3600 } = {}) {
  if (!isPushAddress(endpoint)) return 'gone';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: signature(endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(seconds), Urgency: 'high' },
      body: encrypt(JSON.stringify(message), { p256dh, auth }),
    });
    await response.arrayBuffer().catch(() => {});
    if (response.ok) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    console.error('phone notification refused:', new URL(endpoint).hostname, response.status);
    return 'failed';
  } catch (error) {
    console.error('phone notification failed:', new URL(endpoint).hostname, error.name);
    return 'failed';
  }
}

module.exports = { isReady, publicKey, createKeys, isPushAddress, areDeviceKeys, encrypt, signature, send };

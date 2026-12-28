// For tests: a made-up phone that makes and uses passkeys like a real one.
const crypto = require('crypto');

const SITE = 'https://app.play4perks.com';
const b64 = (data) => Buffer.from(data).toString('base64url');
const sha = (data) => crypto.createHash('sha256').update(data).digest();

function phone({ rsa = false } = {}) {
  const pair = rsa ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const id = crypto.randomBytes(20);
  const client = (type, challenge, origin, more) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...more }));
  const deviceData = (site, flags, count, rest = Buffer.alloc(0)) => {
    const head = Buffer.alloc(5);
    head[0] = flags;
    head.writeUInt32BE(count, 1);
    return Buffer.concat([sha(new URL(site).hostname), head, rest]);
  };
  return {
    id: b64(id),
    add(challenge, { origin = SITE, site = origin, flags = 0x45, type = 'webauthn.create', count = 0, more } = {}) {
      const size = Buffer.alloc(2);
      size.writeUInt16BE(id.length);
      return {
        id: b64(id), clientData: b64(client(type, challenge, origin, more)), deviceData: b64(deviceData(site, flags, count, Buffer.concat([Buffer.alloc(16), size, id, Buffer.alloc(30)]))),
        publicKey: b64(pair.publicKey.export({ format: 'der', type: 'spki' })), algorithm: rsa ? -257 : -7,
      };
    },
    signIn(challenge, { origin = SITE, site = origin, flags = 0x05, type = 'webauthn.get', count = 0, more } = {}) {
      const [clientData, data] = [client(type, challenge, origin, more), deviceData(site, flags, count)];
      return { id: b64(id), clientData: b64(clientData), deviceData: b64(data), signature: b64(crypto.sign('sha256', Buffer.concat([data, sha(clientData)]), pair.privateKey)) };
    },
  };
}

module.exports = { phone, b64, SITE };

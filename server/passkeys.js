// Sign in with face or fingerprint (passkeys, the WebAuthn standard), for players only.
//
// The phone or computer makes a key pair and keeps the private half; it uses it only after it has
// checked its owner's face, finger or screen code. We store the public half and check a signature
// over a question we just asked. No face or finger data exists here, and the password keeps working.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireCustomerAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { createNotification } = require('./notificationService');

const QUESTION_MINUTES = 5;
const MAX_PASSKEYS = 10; // per player; the one not used for the longest time goes
const ALGORITHMS = { [-7]: 'ec', [-257]: 'rsa' }; // ES256 (phones, Macs) and RS256 (older Windows)
const DEVICES = ['iPhone', 'iPad', 'Android', 'Mac', 'Windows', 'Computer'];
const FLAG = { present: 0x01, verified: 0x04, hasKey: 0x40 };

const sha256 = (data) => crypto.createHash('sha256').update(data).digest();
const bytes = (text, max) => {
  if (typeof text !== 'string' || !text || text.length > max || !/^[\w-]+$/.test(text)) throw new PasskeyError('MALFORMED');
  return Buffer.from(text, 'base64url');
};
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

class PasskeyError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// ---------- The question ----------
// It holds its own expiry time and our stamp, so asking stores nothing. `who` is the player it was
// made for (adding a passkey) or '' (signing in, when we do not know yet who it is).

const stamp = (body, purpose, who) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`passkey:${purpose}:${who}:`).update(body).digest().subarray(0, 16);

function makeQuestion(purpose, who = '', now = Date.now()) {
  const body = Buffer.alloc(22);
  crypto.randomFillSync(body, 0, 16);
  body.writeUIntBE(now + QUESTION_MINUTES * 60_000, 16, 6);
  return Buffer.concat([body, stamp(body, purpose, who)]).toString('base64url');
}

const answered = new Map(); // question -> when it runs out; each question is answered once
function takeQuestion(question, purpose, who = '', now = Date.now()) {
  const value = Buffer.from(String(question || ''), 'base64url');
  if (value.length !== 38) throw new PasskeyError('OLD_QUESTION');
  const body = value.subarray(0, 22);
  const until = body.readUIntBE(16, 6);
  const key = value.toString('base64url');
  if (!same(value.subarray(22), stamp(body, purpose, who)) || until <= now || answered.has(key)) throw new PasskeyError('OLD_QUESTION');
  for (const [old, end] of answered) if (end <= now) answered.delete(old);
  answered.set(key, until);
}

// ---------- Checking what the device sent ----------

// Our own addresses; a passkey belongs to the one it was made on. Browsers refuse to use it elsewhere.
const OWN_SITE = /^(?:https:\/\/(?:app|devapp)\.play4perks\.com|http:\/\/localhost(?::\d+)?)$/;

function readClientData(text, type, purpose, who, now) {
  const raw = bytes(text, 4000);
  let data;
  try { data = JSON.parse(raw.toString('utf8')); } catch { throw new PasskeyError('MALFORMED'); }
  if (data?.type !== type || data.crossOrigin === true || !OWN_SITE.test(data.origin)) throw new PasskeyError('WRONG_SITE');
  takeQuestion(data.challenge, purpose, who, now);
  return { raw, site: new URL(data.origin).hostname };
}

function readDeviceData(text, site) {
  const raw = bytes(text, 4000);
  if (raw.length < 37 || !same(raw.subarray(0, 32), sha256(site))) throw new PasskeyError('WRONG_SITE');
  const flags = raw[32];
  // "verified": the device checked a face, a finger or the screen code, not just a tap.
  if (!(flags & FLAG.present) || !(flags & FLAG.verified)) throw new PasskeyError('NOT_VERIFIED');
  return { raw, flags, count: raw.readUInt32BE(33) };
}

function readPublicKey(text, algorithm) {
  let key;
  try { key = crypto.createPublicKey({ key: bytes(text, 1200), format: 'der', type: 'spki' }); } catch { throw new PasskeyError('MALFORMED'); }
  const { namedCurve, modulusLength } = key.asymmetricKeyDetails || {};
  const good = key.asymmetricKeyType === ALGORITHMS[algorithm]
    && (algorithm === -7 ? namedCurve === 'prime256v1' : modulusLength >= 2048 && modulusLength <= 4096);
  if (!good) throw new PasskeyError('MALFORMED');
  return key;
}

function checkNewPasskey(body, phone, now) {
  const { site } = readClientData(body?.clientData, 'webauthn.create', 'add', phone, now);
  const { raw, flags, count } = readDeviceData(body.deviceData, site);
  const id = bytes(body.id, 1400);
  if (!(flags & FLAG.hasKey) || raw.length < 55) throw new PasskeyError('MALFORMED');
  if (!same(raw.subarray(55, 55 + raw.readUInt16BE(53)), id)) throw new PasskeyError('MALFORMED');
  const algorithm = Number(body.algorithm);
  readPublicKey(body.publicKey, algorithm);
  return { id: body.id, publicKey: body.publicKey, algorithm, site, count };
}

// `passkey` is the stored row. Returns the device's new count.
function checkSignIn(body, passkey, now) {
  const client = readClientData(body?.clientData, 'webauthn.get', 'sign-in', '', now);
  if (client.site !== passkey.site) throw new PasskeyError('WRONG_SITE');
  const { raw, count } = readDeviceData(body.deviceData, client.site);
  const key = readPublicKey(passkey.publicKey, passkey.algorithm);
  if (!crypto.verify('sha256', Buffer.concat([raw, sha256(client.raw)]), key, bytes(body.signature, 1400))) throw new PasskeyError('WRONG_SIGNATURE');
  // Devices that count only count up; most phones always say 0. A lower number means a copied key.
  if ((count || passkey.count) && count <= passkey.count) throw new PasskeyError('COPIED_KEY');
  return count;
}

// ---------- For signed-in players: add, see, remove ----------

const idHash = (id) => sha256(Buffer.from(id, 'base64url')).toString('hex');
const fail = (res, action, error) => {
  if (error instanceof PasskeyError) {
    return res.status(400).json({ success: false, code: error.code, message: error.code === 'OLD_QUESTION' ? 'That took too long. Please try again.' : 'This did not work on this device. Your password still works.' });
  }
  console.error(`${action} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

async function list(phone) {
  const [rows] = await db.query('SELECT id, device, created_at AS createdAt, last_used_at AS lastUsedAt FROM player_passkeys WHERE phone = ? ORDER BY id DESC', [phone]);
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

const router = express.Router();
router.use(requireCustomerAuth, express.json({ limit: '16kb' }), (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

router.get('/', async (req, res) => {
  try { return res.json({ success: true, passkeys: await list(req.customerPhone) }); } catch (error) { return fail(res, 'list passkeys', error); }
});

router.post('/question', async (req, res) => {
  try {
    const phone = req.customerPhone;
    const [[[player]], [mine]] = await Promise.all([
      db.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ?', [phone, requestRoomId(req)]),
      db.query('SELECT credential_id AS id FROM player_passkeys WHERE phone = ?', [phone]),
    ]);
    return res.json({
      success: true,
      challenge: makeQuestion('add', phone),
      // The device shows the name and number to its owner. The id is only a stamp: it says nothing by itself.
      user: { id: crypto.createHmac('sha256', process.env.JWT_SECRET).update(`passkey-player:${phone}`).digest('base64url'), name: phone, displayName: player?.name || 'Play4Perks player' },
      algorithms: Object.keys(ALGORITHMS).map(Number),
      have: mine.map(({ id }) => id),
    });
  } catch (error) {
    return fail(res, 'prepare passkey', error);
  }
});

router.post('/', async (req, res) => {
  const phone = req.customerPhone;
  try {
    const passkey = checkNewPasskey(req.body, phone);
    const device = DEVICES.includes(req.body.device) ? req.body.device : 'Computer';
    const [added] = await db.query(
      `INSERT INTO player_passkeys (phone, credential_hash, credential_id, public_key, algorithm, site, sign_count, device)
       SELECT phone, ?, ?, ?, ?, ?, ?, ? FROM customers WHERE phone = ?`,
      [idHash(passkey.id), passkey.id, passkey.publicKey, passkey.algorithm, passkey.site, passkey.count, device, phone],
    );
    if (!added.affectedRows) throw new Error('The player has no account.');
    await db.query(
      `DELETE FROM player_passkeys WHERE phone = ? AND id <> ? AND id NOT IN (
         SELECT id FROM (SELECT id FROM player_passkeys WHERE phone = ? ORDER BY COALESCE(last_used_at, created_at) DESC, id DESC LIMIT ${MAX_PASSKEYS}) newest)`,
      [phone, added.insertId, phone],
    );
    await createNotification({
      recipientRole: 'customer', recipientId: phone, gameRoomId: requestRoomId(req), title: 'Face or fingerprint sign-in is on',
      message: `It was turned on for your ${device === 'Computer' ? 'computer' : device}. If this was not you, remove it in Settings and change your password.`,
      eventKey: `passkey-added:${added.insertId}`, actionUrl: '/customer/settings',
    }).catch((error) => console.error('passkey notice failed:', error.message));
    return res.status(201).json({ success: true, id: added.insertId, passkeys: await list(phone) });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, code: 'ALREADY_ON', message: 'It is already on for this device.' });
    return fail(res, 'add passkey', error);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM player_passkeys WHERE id = ? AND phone = ?', [String(req.params.id), req.customerPhone]);
    return res.json({ success: true, passkeys: await list(req.customerPhone) });
  } catch (error) {
    return fail(res, 'remove passkey', error);
  }
});

// ---------- Signing in ----------

// `openSession(phone)` answers like the password sign-in: { status, body }.
function signInRouter(openSession) {
  const signIn = express.Router();
  signIn.use(express.json({ limit: '16kb' }), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  signIn.post('/question', (req, res) => res.json({ success: true, challenge: makeQuestion('sign-in') }));

  signIn.post('/', async (req, res) => {
    try {
      const id = bytes(req.body?.id, 1400).toString('base64url');
      const [[passkey]] = await db.query('SELECT id, phone, public_key AS publicKey, algorithm, site, sign_count AS count FROM player_passkeys WHERE credential_hash = ?', [idHash(id)]);
      if (!passkey) return res.status(401).json({ success: false, code: 'UNKNOWN_PASSKEY', message: 'This is no longer set up. Log in with your password, then turn it on again.' });
      const count = checkSignIn(req.body, { ...passkey, count: Number(passkey.count) });
      await db.query('UPDATE player_passkeys SET sign_count = ?, last_used_at = NOW() WHERE id = ?', [count, passkey.id]);
      const { status, body } = await openSession(passkey.phone);
      // The password's words would be wrong here: the key was right, but no game room is open to them.
      return res.status(status).json(body.code === 'INVALID_CREDENTIALS' ? { ...body, message: 'You are not in a game room right now. Please contact your game room.' } : body);
    } catch (error) {
      if (error instanceof PasskeyError && error.code !== 'OLD_QUESTION') console.error('passkey sign-in refused:', error.code);
      return fail(res, 'passkey sign-in', error);
    }
  });
  return signIn;
}

module.exports = { router, signInRouter, makeQuestion, takeQuestion, checkNewPasskey, checkSignIn };

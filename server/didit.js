// Didit (didit.me) checks a player's ID and selfie on its own page. This file is only the
// conversation with Didit: start a check, read its result, fetch the ID photo, delete the check,
// and tell a real message from Didit from a fake one. What we do with a result is in
// birthdayIdCheck.js.
//
// It is on when DIDIT_API_KEY, DIDIT_WORKFLOW_ID and DIDIT_WEBHOOK_SECRET are all set. A key that
// starts with sk_test_ is Didit's test mode: the results are pretend.
const crypto = require('crypto');

const BASE_URL = 'https://verification.didit.me/v3';
const TIMEOUT_MS = 15000;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_AGE_SECONDS = 300;
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const setting = (name) => String(process.env[name] || '').trim();
const isReady = () => Boolean(setting('DIDIT_API_KEY') && setting('DIDIT_WORKFLOW_ID') && setting('DIDIT_WEBHOOK_SECRET'));
const isTestMode = () => setting('DIDIT_API_KEY').startsWith('sk_test_');
const isSessionId = (value) => SESSION_ID.test(String(value || ''));

// The answer's text is never put in an error: it can hold personal details.
async function call(method, path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'x-api-key': setting('DIDIT_API_KEY'), Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw Object.assign(new Error(`Didit answered ${response.status} to ${method} ${path.replace(/[0-9a-f-]{36}/i, '…')}`), { status: response.status });
  return response.json().catch(() => ({}));
}

// `person` is a made-up reference, never a phone number.
async function startCheck({ person, returnUrl }) {
  const session = await call('POST', '/session/', { workflow_id: setting('DIDIT_WORKFLOW_ID'), vendor_data: person, callback: returnUrl, callback_method: 'both' });
  const url = String(session.url || '');
  if (!isSessionId(session.session_id) || !/^https:\/\/([a-z0-9-]+\.)*didit\.me\//i.test(url)) throw new Error('Didit sent an unexpected answer.');
  return { sessionId: session.session_id, url };
}

const readResult = (sessionId) => call('GET', `/session/${sessionId}/decision/`);

// Already gone counts as deleted.
async function deleteCheck(sessionId) {
  try {
    await call('DELETE', `/session/${sessionId}/delete/`);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
}

async function fetchPhoto(url) {
  if (!/^https:\/\//i.test(String(url || ''))) return null;
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_PHOTO_BYTES) return null;
  const data = Buffer.from(await response.arrayBuffer());
  return data.length && data.length <= MAX_PHOTO_BYTES ? data : null;
}

// ---------- Messages from Didit ----------

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}

const same = (a, b) => {
  const [left, right] = [Buffer.from(String(a)), Buffer.from(String(b))];
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

// The parsed message, or null when it is not a fresh message signed with our secret. While a
// secret is being replaced Didit also signs with the old one ("-Previous").
function readMessage(raw, header, now = Date.now()) {
  const secret = setting('DIDIT_WEBHOOK_SECRET');
  const sentAt = Number(header('x-timestamp'));
  if (!secret || !Buffer.isBuffer(raw) || !raw.length || !Number.isFinite(sentAt) || Math.abs(now / 1000 - sentAt) > MAX_AGE_SECONDS) return null;
  let message;
  try { message = JSON.parse(raw.toString('utf8')); } catch { return null; }
  const sign = (data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
  const signed = (name, data) => [header(name), header(`${name}-previous`)].some((given) => given && same(given, sign(data)));
  return signed('x-signature', raw) || signed('x-signature-v2', JSON.stringify(sorted(message))) ? message : null;
}

module.exports = { isReady, isTestMode, isSessionId, startCheck, readResult, deleteCheck, fetchPhoto, readMessage };

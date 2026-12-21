// PayFe Transaction Report API: builds the signed request and turns PayFe's reply into either
// the list of rows or a plain-words error. It talks to PayFe only; what to keep is payfeReport.js.
//
// PayFe's rules (Transaction report API guide, December 2026):
// - POST https://payfe.app/api/transactions/report with {"startDateTime","endDateTime"}, both UTC
//   "yyyy-MM-dd HH:mm:ss" and both included.
// - Headers: X-Api-Authorization-Key (the API key), X-Timestamp (now, ISO 8601 UTC, accepted for
//   300 seconds), X-Nonce (new for every send, retries included) and X-Signature: Base64
//   HMAC-SHA256 of "POST|<path>|<timestamp>|<nonce>|<exact body>" keyed with the report signing
//   secret, taken as literal UTF-8 text (a trailing "=" is part of it).
// - Only allow-listed source IPs are served (403 otherwise).
//
// The key and the secret come from the server's .env and are never written to logs or replies.

const crypto = require('crypto');

const DEFAULT_REPORT_URL = 'https://payfe.app/api/transactions/report';
const DEFAULT_TIMEOUT_MS = 60 * 1000;

const pad = (value) => String(value).padStart(2, '0');

// A moment as PayFe's UTC date format, "yyyy-MM-dd HH:mm:ss".
function formatPayfeUtc(instant) {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) throw new Error('formatPayfeUtc needs a valid date.');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function signReportRequest({ signingSecret, pathname, timestamp, nonce, body }) {
  const message = ['POST', pathname, timestamp, nonce, body].join('|');
  return crypto.createHmac('sha256', Buffer.from(String(signingSecret), 'utf8')).update(message, 'utf8').digest('base64');
}

// The exact request to send. The body string is the one that gets signed, so it must be sent
// byte for byte as returned here.
function buildReportRequest({ apiKey, signingSecret, startDateTime, endDateTime, url = DEFAULT_REPORT_URL, now = new Date(), nonce = crypto.randomUUID() }) {
  if (!apiKey || !signingSecret) throw new Error('PayFe API key and signing secret are required.');
  if (String(nonce).includes('|')) throw new Error('The nonce must not contain "|".');
  const body = JSON.stringify({ startDateTime, endDateTime });
  const timestamp = now.toISOString();
  const { pathname } = new URL(url);
  return {
    url,
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Authorization-Key': apiKey,
      'X-Timestamp': timestamp,
      'X-Nonce': nonce,
      'X-Signature': signReportRequest({ signingSecret, pathname, timestamp, nonce, body }),
    },
  };
}

function readConfig(env = process.env) {
  return {
    apiKey: String(env.PAYFE_API_KEY || '').trim(),
    signingSecret: String(env.PAYFE_REPORT_SIGNING_SECRET || ''),
    url: String(env.PAYFE_REPORT_URL || '').trim() || DEFAULT_REPORT_URL,
  };
}

// Error codes for the sync page, each with what it means in plain words and whether trying the
// same range again later can fix it on its own.
const ERRORS = {
  NOT_CONFIGURED: { retry: false, message: 'The PayFe API key or signing secret is not set on this server.' },
  IP_NOT_ALLOWED: { retry: false, message: "PayFe refused this server's IP address. Ask PayFe to allow-list it." },
  CLOCK_OFF: { retry: true, message: "PayFe says the request time is wrong or too old. Check the server's clock." },
  AUTH_FAILED: { retry: false, message: 'PayFe did not accept the API key or the signature. Check the key and the signing secret.' },
  BAD_REQUEST: { retry: false, message: 'PayFe did not accept the date range we asked for.' },
  PAYFE_UNAVAILABLE: { retry: true, message: 'PayFe had a problem on its side. We will try again.' },
  NETWORK: { retry: true, message: 'Could not reach PayFe. We will try again.' },
  BAD_RESPONSE: { retry: true, message: 'PayFe sent a reply we could not read. We will try again.' },
  RATE_LIMITED: { retry: true, message: 'PayFe asked us to slow down. We will try again.' },
  INCOMPLETE: { retry: true, message: 'PayFe said it had more transactions than it sent. We will try again.' },
};

function failure(code, details = {}) {
  return { ok: false, code, retry: ERRORS[code].retry, message: ERRORS[code].message, ...details };
}

function classifyFailure(httpStatus, payfeMessage) {
  const text = String(payfeMessage || '').toLowerCase();
  if (httpStatus === 403) return 'IP_NOT_ALLOWED';
  if (httpStatus === 401) return /timestamp|replay/.test(text) ? 'CLOCK_OFF' : 'AUTH_FAILED';
  if (httpStatus === 400) return 'BAD_REQUEST';
  if (httpStatus === 429) return 'RATE_LIMITED';
  if (httpStatus >= 500) return 'PAYFE_UNAVAILABLE';
  return 'BAD_RESPONSE';
}

// Asks PayFe for one UTC range. Returns { ok: true, rows } or { ok: false, code, message, ... }.
// It never throws for PayFe or network problems, so a sync run can record the error and move on.
async function fetchReport({ startDateTime, endDateTime }, options = {}) {
  const config = { ...readConfig(options.env), ...options.config };
  if (!config.apiKey || !config.signingSecret) return failure('NOT_CONFIGURED');

  const fetchImpl = options.fetch || globalThis.fetch;
  const request = buildReportRequest({
    apiKey: config.apiKey,
    signingSecret: config.signingSecret,
    url: config.url,
    startDateTime,
    endDateTime,
    now: options.now ? options.now() : new Date(),
    nonce: options.nonce ? options.nonce() : crypto.randomUUID(),
  });

  let response;
  let text;
  try {
    response = await fetchImpl(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(options.timeoutMs || DEFAULT_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (error) {
    return failure('NETWORK', { detail: error.name === 'TimeoutError' ? 'timed out' : error.message });
  }

  let reply = null;
  try { reply = JSON.parse(text); } catch { /* handled below */ }

  const succeeded = response.ok && reply && reply.isSucceed === true && String(reply.status).toLowerCase() === 'success';
  if (succeeded) {
    const rows = reply.apiData && Array.isArray(reply.apiData.transactions) ? reply.apiData.transactions : null;
    if (!rows) return failure('BAD_RESPONSE', { httpStatus: response.status });
    // A reply that says it holds more rows than it sent was cut short (PayFe has no paging):
    // keeping part of a period would look like a quiet day, so the whole check is tried again.
    const count = reply.apiData.count === undefined || reply.apiData.count === null ? rows.length : Number(reply.apiData.count);
    if (!Number.isFinite(count)) return failure('BAD_RESPONSE', { httpStatus: response.status });
    if (count > rows.length) return failure('INCOMPLETE', { httpStatus: response.status, expected: count, received: rows.length });
    return { ok: true, rows, count: rows.length };
  }

  const httpStatus = response.ok && reply && Number.isInteger(reply.statusCode) ? reply.statusCode : response.status;
  const payfeMessage = reply && typeof reply.message === 'string' ? reply.message.slice(0, 300) : null;
  if (!reply && response.ok) return failure('BAD_RESPONSE', { httpStatus });
  return failure(classifyFailure(httpStatus, payfeMessage), { httpStatus, payfeMessage });
}

module.exports = {
  DEFAULT_REPORT_URL,
  ERRORS,
  buildReportRequest,
  fetchReport,
  formatPayfeUtc,
  readConfig,
  signReportRequest,
};

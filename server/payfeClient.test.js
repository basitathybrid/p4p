const test = require('node:test');
const assert = require('node:assert/strict');

const { buildReportRequest, fetchReport, formatPayfeUtc, signReportRequest } = require('./payfeClient');

// Made-up credentials: never real ones in tests. The secret ends in "=" because PayFe's guide
// says a trailing "=" is part of the secret, not Base64 padding to strip.
const API_KEY = 'test-api-key-123';
const SECRET = 'dGVzdC1zaWduaW5nLXNlY3JldA==';
const URL = 'https://payfe.app/api/transactions/report';

// PayFe's own Postman pre-request script, copied from page 2 of their guide with the two
// placeholders filled in with the made-up credentials above. Running it next to our code proves
// we sign requests exactly the way PayFe checks them.
const PAYFE_POSTMAN_SCRIPT = `
const apiKey = '${API_KEY}';
const reportKey = '${SECRET}';

try {
  if (apiKey.startsWith('<') || reportKey.startsWith('<')) {
    throw new Error('Replace both credential placeholders.');
  }
  const url = new URL(pm.variables.replaceIn(pm.request.url.toString()));
  const raw = pm.request.body?.raw;
  if (pm.request.method !== 'POST' || pm.request.body?.mode !== 'raw' || !raw) {
    throw new Error('Use POST and enter the dates under Body > raw > JSON.');
  }
  if (/\\{\\{\\s*\\$/.test(raw)) {
    throw new Error('Use fixed dates or saved date variables in the body.');
  }
  const body = pm.variables.replaceIn(raw);
  if (body.includes('{{')) throw new Error('Resolve all body variables.');
  JSON.parse(body);

  const timestamp = new Date().toISOString();
  const nonce = pm.variables.replaceIn('{{$guid}}');
  const message = ['POST', url.pathname, timestamp, nonce, body].join('|');
  const utf8 = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', utf8.encode(reportKey), { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, utf8.encode(message));
  const signature = btoa(String.fromCharCode(...new Uint8Array(digest)));

  const headers = {
    'Content-Type': 'application/json',
    'X-Api-Authorization-Key': apiKey,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': signature
  };
  pm.request.headers.remove('Authorization');
  for (const [key, value] of Object.entries(headers)) {
    pm.request.headers.upsert({ key, value });
  }
} catch (error) {
  pm.execution.skipRequest();
  throw error;
}
`;

async function runPostmanScript(rawBody, nonce) {
  const headers = {};
  const pm = {
    variables: { replaceIn: (text) => String(text).replace('{{$guid}}', nonce) },
    request: {
      url: { toString: () => URL },
      method: 'POST',
      body: { mode: 'raw', raw: rawBody },
      headers: { remove() {}, upsert: ({ key, value }) => { headers[key] = value; } },
    },
    execution: { skipRequest() { throw new Error('Postman script skipped the request.'); } },
  };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  await new AsyncFunction('pm', PAYFE_POSTMAN_SCRIPT)(pm);
  return headers;
}

test("our signature matches PayFe's own Postman script", async () => {
  const body = JSON.stringify({ startDateTime: '2026-12-20 00:00:00', endDateTime: '2026-12-20 23:59:59' });
  const nonce = '5f0c7d2e-8a41-4b8e-9d0a-2c4c1f6b7e90';
  const postman = await runPostmanScript(body, nonce);

  const ours = buildReportRequest({
    apiKey: API_KEY,
    signingSecret: SECRET,
    startDateTime: '2026-12-20 00:00:00',
    endDateTime: '2026-12-20 23:59:59',
    now: new Date(postman['X-Timestamp']),
    nonce,
  });

  assert.equal(ours.body, body);
  assert.deepEqual(ours.headers, postman);
});

test('a different secret, body, nonce or time gives a different signature', () => {
  const base = { signingSecret: SECRET, pathname: '/api/transactions/report', timestamp: '2026-12-21T10:00:00.000Z', nonce: 'n1', body: '{"a":1}' };
  const signature = signReportRequest(base);
  assert.notEqual(signReportRequest({ ...base, signingSecret: SECRET.slice(0, -1) }), signature, 'the trailing = is part of the secret');
  assert.notEqual(signReportRequest({ ...base, body: '{"a": 1}' }), signature, 'whitespace in the body matters');
  assert.notEqual(signReportRequest({ ...base, nonce: 'n2' }), signature);
  assert.notEqual(signReportRequest({ ...base, timestamp: '2026-12-21T10:00:01.000Z' }), signature);
  assert.match(signature, /^[A-Za-z0-9+/]{43}=$/, 'standard Base64 of a 32-byte digest');
});

test("dates are sent in PayFe's UTC format", () => {
  assert.equal(formatPayfeUtc(new Date('2026-12-21T04:05:06.789Z')), '2026-12-21 04:05:06');
  assert.equal(formatPayfeUtc(new Date('2026-01-02T23:59:59Z')), '2026-01-02 23:59:59');
});

test('every request gets a fresh nonce, and a nonce with "|" is refused', () => {
  const args = { apiKey: API_KEY, signingSecret: SECRET, startDateTime: '2026-12-20 00:00:00', endDateTime: '2026-12-20 00:04:59' };
  assert.notEqual(buildReportRequest(args).headers['X-Nonce'], buildReportRequest(args).headers['X-Nonce']);
  assert.throws(() => buildReportRequest({ ...args, nonce: 'a|b' }), /must not contain/);
});

function fakeFetch(status, body, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
}

const config = { apiKey: API_KEY, signingSecret: SECRET, url: URL };
const range = { startDateTime: '2026-12-20 00:00:00', endDateTime: '2026-12-20 00:04:59' };

test('a successful reply returns the rows, and the request is sent exactly as signed', async () => {
  const calls = [];
  const rows = [{ referenceId: 'R1' }];
  const result = await fetchReport(range, {
    config,
    fetch: fakeFetch(200, { status: 'success', isSucceed: true, statusCode: 200, message: 'ok', apiData: { count: 1, transactions: rows } }, calls),
  });
  assert.deepEqual(result, { ok: true, rows, count: 1 });
  assert.equal(calls[0].url, URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, JSON.stringify(range));
  assert.equal(calls[0].init.headers['X-Api-Authorization-Key'], API_KEY);
  const { headers } = calls[0].init;
  assert.equal(headers['X-Signature'], signReportRequest({
    signingSecret: SECRET, pathname: '/api/transactions/report', timestamp: headers['X-Timestamp'], nonce: headers['X-Nonce'], body: calls[0].init.body,
  }));
});

test('an empty period is a success with no rows', async () => {
  const result = await fetchReport(range, { config, fetch: fakeFetch(200, { status: 'success', isSucceed: true, statusCode: 200, apiData: { count: 0, transactions: [] } }) });
  assert.deepEqual(result, { ok: true, rows: [], count: 0 });
});

test("PayFe's errors become plain-words codes, and secrets never appear in them", async () => {
  const cases = [
    [403, 'The source IP is not authorized for this report.', 'IP_NOT_ALLOWED', false],
    [401, 'Invalid request signature.', 'AUTH_FAILED', false],
    [401, 'Invalid Authorization key or Authorization key not allowed for this API', 'AUTH_FAILED', false],
    [401, 'Invalid or expired timestamp.', 'CLOCK_OFF', true],
    [401, 'Replay request detected.', 'CLOCK_OFF', true],
    [400, 'endDateTime must be at or after startDateTime.', 'BAD_REQUEST', false],
    [500, 'Sorry! We have encountered an issue. Please try again later!', 'PAYFE_UNAVAILABLE', true],
    [503, 'Report authentication is temporarily unavailable.', 'PAYFE_UNAVAILABLE', true],
  ];
  for (const [status, message, code, retry] of cases) {
    const result = await fetchReport(range, { config, fetch: fakeFetch(status, { status: 'failed', isSucceed: false, statusCode: status, message }) });
    assert.equal(result.ok, false);
    assert.equal(result.code, code, message);
    assert.equal(result.retry, retry, message);
    assert.equal(result.httpStatus, status);
    assert.equal(result.payfeMessage, message);
    assert.ok(result.message.length > 10);
    const shown = JSON.stringify(result);
    assert.ok(!shown.includes(API_KEY) && !shown.includes(SECRET), 'no credentials in the result');
  }
});

test('a failed status inside an HTTP 200 reply is still treated as a failure', async () => {
  const result = await fetchReport(range, { config, fetch: fakeFetch(200, { status: 'failed', isSucceed: false, statusCode: 401, message: 'Invalid request signature.' }) });
  assert.equal(result.code, 'AUTH_FAILED');
});

test('no network, a timeout or an unreadable reply are retryable errors', async () => {
  const offline = await fetchReport(range, { config, fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(offline.code, 'NETWORK');
  assert.equal(offline.retry, true);

  const slow = await fetchReport(range, {
    config,
    timeoutMs: 20,
    fetch: (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))),
  });
  assert.equal(slow.code, 'NETWORK');
  assert.equal(slow.detail, 'timed out');

  const html = await fetchReport(range, { config, fetch: fakeFetch(200, '<html>maintenance</html>') });
  assert.equal(html.code, 'BAD_RESPONSE');

  const noList = await fetchReport(range, { config, fetch: fakeFetch(200, { status: 'success', isSucceed: true, statusCode: 200, apiData: {} }) });
  assert.equal(noList.code, 'BAD_RESPONSE');
});

test('without the key and secret on the server nothing is sent', async () => {
  let called = false;
  const result = await fetchReport(range, { env: {}, fetch: async () => { called = true; } });
  assert.equal(result.code, 'NOT_CONFIGURED');
  assert.equal(called, false);
});

// ---- Pre-launch checks ----

test('PayFe asking us to slow down (429) is a retryable "slow down", not "unexpected"', async () => {
  const result = await fetchReport(range, { config, fetch: fakeFetch(429, { status: 'failed', isSucceed: false, statusCode: 429, message: 'Too many requests' }) });
  assert.equal(result.code, 'RATE_LIMITED');
  assert.equal(result.retry, true);
});

test('a reply that says it has more rows than it sent is refused as cut short', async () => {
  const reply = (count, rows) => fakeFetch(200, { status: 'success', isSucceed: true, statusCode: 200, apiData: { count, transactions: rows } });
  const short = await fetchReport(range, { config, fetch: reply(5, [{}, {}, {}]) });
  assert.equal(short.ok, false);
  assert.equal(short.code, 'INCOMPLETE');
  assert.equal(short.retry, true);
  assert.equal(short.rows, undefined, 'no partial rows are handed on');
  assert.deepEqual([short.expected, short.received], [5, 3]);

  assert.equal((await fetchReport(range, { config, fetch: reply(undefined, [{}, {}]) })).count, 2);
  assert.equal((await fetchReport(range, { config, fetch: reply('2', [{}, {}]) })).ok, true);
  assert.equal((await fetchReport(range, { config, fetch: reply(1, [{}, {}]) })).count, 2);
  assert.equal((await fetchReport(range, { config, fetch: reply('lots', [{}]) })).code, 'BAD_RESPONSE');
});

test('other broken replies: a list that is not a list, an empty body, a 502 HTML page', async () => {
  const notList = await fetchReport(range, { config, fetch: fakeFetch(200, { status: 'success', isSucceed: true, apiData: { count: 1, transactions: { 0: {} } } }) });
  assert.equal(notList.code, 'BAD_RESPONSE');
  const empty = await fetchReport(range, { config, fetch: fakeFetch(200, '') });
  assert.equal(empty.code, 'BAD_RESPONSE');
  const gateway = await fetchReport(range, { config, fetch: fakeFetch(502, '<html>Bad gateway</html>') });
  assert.equal(gateway.code, 'PAYFE_UNAVAILABLE');
  assert.equal(gateway.retry, true);
});

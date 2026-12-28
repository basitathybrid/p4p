const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'payfe-sync-test-secret';

const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true;
const { app } = require('./index');
const { signSupervisorToken } = require('./auth');
const jwt = require('jsonwebtoken');
const { chooseWindow, compareSends, linkStoredRefunds, runPayfeSync, safeError } = require('./payfeSync');

// Fake credentials: the real ones never appear in tests.
const ENV = { PAYFE_API_KEY: 'test-api-key-123', PAYFE_REPORT_SIGNING_SECRET: 'dGVzdC1zaWduaW5nLXNlY3JldA==' };
const NOW = new Date('2026-12-21T17:00:00Z');
const ROOM = '6326749';

// A PayFe row; phone numbers are fictional (555 numbers).
const row = (fields) => ({
  phoneNumber: '+12025550111',
  transactionId: '1000000000001',
  referenceId: 'REF-1',
  transactionType: 'Send',
  isFee: false,
  transactionDateTime: '2026-12-21 15:00:00',
  amountUsd: 20,
  amountSats: 21000,
  transactionStatus: 'Completed',
  transactionSystem: 'BCS',
  grName: ROOM,
  ...fields,
});

const payfeReply = (rows) => async () => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({ isSucceed: true, status: 'Success', statusCode: 200, apiData: { count: rows.length, transactions: rows } }),
});

// An in-memory stand-in for the two PayFe tables, answering the queries payfeSync makes.
function fakeDatabase({ runs = [] } = {}) {
  const state = { stored: new Map(), runs: [...runs], queries: [], lockHeld: false };
  const answer = async (sql, params = []) => {
    state.queries.push({ sql, params });
    if (sql.includes('GET_LOCK')) {
      if (state.lockHeld) return [[{ acquired: 0 }]];
      state.lockHeld = true;
      return [[{ acquired: 1 }]];
    }
    if (sql.includes('RELEASE_LOCK')) { state.lockHeld = false; return [[{ released: 1 }]]; }
    if (sql.includes("run_kind = 'recheck' AND ok = 1")) {
      const ends = state.runs.filter((run) => run.kind === 'recheck' && run.ok).map((run) => run.end);
      return [[{ endedAt: ends.length ? ends.sort().at(-1) : null }]];
    }
    if (sql.includes('MAX(window_end_utc) AS endedAt FROM payfe_sync_runs WHERE ok = 1')) {
      const ends = state.runs.filter((run) => run.ok).map((run) => run.end);
      return [[{ endedAt: ends.length ? ends.sort().at(-1) : null }]];
    }
    if (sql.includes('INSERT INTO payfe_sync_runs')) {
      state.runs.push({ id: state.runs.length + 1, kind: params[0], start: params[1], end: params[2], ok: null, startedBy: params[3] });
      return [{ insertId: state.runs.length }];
    }
    if (sql.includes('UPDATE payfe_sync_runs SET finished_at = UTC_TIMESTAMP(), ok = 1')) {
      const run = state.runs[params.at(-1) - 1];
      Object.assign(run, { ok: true, received: params[0], roomTransactions: params[1], inserted: params[2], updated: params[3], unchanged: params[4] });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('UPDATE payfe_sync_runs SET finished_at = UTC_TIMESTAMP(), ok = 0')) {
      const run = state.runs[params.at(-1) - 1];
      Object.assign(run, { ok: false, errorCode: sql.includes("'SERVER_ERROR'") ? 'SERVER_ERROR' : params[0], errorMessage: sql.includes("'SERVER_ERROR'") ? params[0] : params[1] });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM game_rooms WHERE is_active = 1 OR delete_after IS NULL ORDER BY id')) {
      return [[{ id: 1, room_code: ROOM, name: 'Freeplay Kingz' }, { id: 2, room_code: '7000001', name: 'Second Room' }]];
    }
    if (sql.includes('FROM payfe_transactions WHERE reference_id IN (?) OR transaction_id IN (?)')) {
      const [references, transactionIds] = params;
      return [[...state.stored.values()].filter((stored) => references.includes(stored.reference_id) || transactionIds.includes(stored.transaction_id))];
    }
    if (sql.includes("kind = 'payment' AND transaction_type = 'send' AND transaction_id IN (?)")) {
      const [roomId, ids] = params;
      return [[...state.stored.values()].filter((stored) => stored.game_room_id === roomId && stored.kind === 'payment'
        && String(stored.transaction_type).toLowerCase() === 'send' && ids.includes(stored.transaction_id))];
    }
    if (state.failOn && sql.includes(state.failOn)) {
      const error = new Error("Duplicate entry '12025550111-REF-1' for key 'PRIMARY'");
      Object.assign(error, { code: 'ER_DUP_ENTRY', sql: `INSERT ... VALUES ('12025550111', 'REF-1')` });
      throw error;
    }
    if (sql.includes('INSERT INTO payfe_transactions')) {
      const [reference_id, transaction_id, game_room_id, phone, transaction_type, kind, refund_of_reference_id,
        transaction_status, , , , , amount_usd, , fee_usd, net_amount_usd] = params;
      state.stored.set(reference_id, {
        reference_id, transaction_id, game_room_id, phone, transaction_type, kind, refund_of_reference_id,
        transaction_status, amount_usd: amount_usd === null ? null : amount_usd.toFixed(2),
        fee_usd: fee_usd === null ? null : fee_usd.toFixed(2), net_amount_usd: net_amount_usd === null ? null : net_amount_usd.toFixed(2),
      });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('UPDATE payfe_transactions SET')) {
      const stored = state.stored.get(params.at(-1));
      Object.assign(stored, {
        transaction_status: params[0], kind: params[1], refund_of_reference_id: params[2],
        amount_usd: params[3] === null ? null : params[3].toFixed(2),
        fee_usd: params[5] === null ? null : params[5].toFixed(2),
        net_amount_usd: params[6] === null ? null : params[6].toFixed(2),
        previous_status: params[8] ? params[10] : stored.previous_status,
      });
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT is_platform_owner FROM supervisors')) return [[{ is_platform_owner: params[0] === 9 ? 1 : 0 }]];
    if (sql.includes('FROM payfe_sync_runs ORDER BY id DESC')) return [[]];
    if (sql.includes('FROM payfe_sync_runs WHERE ok = 1 ORDER BY id DESC')) return [[]];
    if (sql.includes('FROM game_rooms room LEFT JOIN payfe_transactions')) return [[{ id: 1, name: 'Freeplay Kingz', room_code: ROOM, kept_count: 3, pending: 1 }]];
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) return [{ affectedRows: 1, insertId: 1 }];
    return [[]];
  };
  const connection = { query: answer, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {} };
  const original = { query: db.query, getConnection: db.getConnection };
  db.query = answer;
  db.getConnection = async () => connection;
  return { state, restore: () => Object.assign(db, original) };
}

test('without the PayFe keys nothing runs and the database is not touched', async () => {
  const fake = fakeDatabase();
  try {
    const result = await runPayfeSync({ env: {}, now: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NOT_CONFIGURED');
    assert.equal(fake.state.queries.length, 0);
  } finally {
    fake.restore();
  }
});

test('the first check asks for the last 25 hours and keeps each room its own transactions', async () => {
  const fake = fakeDatabase();
  let sentBody = null;
  const rows = [
    row({ referenceId: 'REF-A' }),
    row({ referenceId: 'REF-A-FEE', transactionType: 'Security Fee', isFee: true, amountUsd: 0.07, transactionSystem: 'PayFe', grName: null }),
    row({ referenceId: 'REF-B', transactionId: '1000000000002', amountUsd: 50, transactionStatus: 'Pending' }),
    row({ referenceId: 'REF-OTHER', transactionId: '1000000000003', grName: '7000001', amountUsd: 10 }),
    row({ referenceId: 'REF-NOT-ROOM', transactionId: '1000000000004', transactionSystem: 'PayFe', grName: null }),
  ];
  const fetch = async (url, init) => { sentBody = JSON.parse(init.body); return payfeReply(rows)(); };
  try {
    const result = await runPayfeSync({ env: ENV, now: NOW, fetch });
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'recheck');
    assert.deepEqual(sentBody, { startDateTime: '2026-12-20 16:00:00', endDateTime: '2026-12-21 17:00:00' });
    assert.equal(result.rowsReceived, 5);
    assert.equal(result.inserted, 3);

    const a = fake.state.stored.get('REF-A');
    assert.equal(a.game_room_id, 1);
    assert.equal(a.amount_usd, '20.00');
    assert.equal(a.fee_usd, '0.07');
    assert.equal(a.net_amount_usd, '19.93');
    assert.equal(fake.state.stored.get('REF-OTHER').game_room_id, 2, "the second room's send is kept for that room");
    assert.equal(fake.state.stored.has('REF-NOT-ROOM'), false);
    assert.equal(fake.state.runs[0].ok, true);
    assert.equal(fake.state.lockHeld, false, 'the lock is let go');
  } finally {
    fake.restore();
  }
});

test('checking again changes nothing, and a Pending that completed is updated', async () => {
  const fake = fakeDatabase();
  try {
    const first = [row({ referenceId: 'REF-B', transactionStatus: 'Pending' })];
    await runPayfeSync({ env: ENV, now: NOW, fetch: payfeReply(first) });

    const again = await runPayfeSync({ env: ENV, now: new Date(NOW.getTime() + 5 * 60000), fetch: payfeReply(first) });
    assert.equal(again.ok, true);
    assert.equal(again.inserted, 0);
    assert.equal(again.updated, 0);
    assert.equal(again.unchanged, 1);

    const later = await runPayfeSync({
      env: ENV, now: new Date(NOW.getTime() + 10 * 60000), fetch: payfeReply([row({ referenceId: 'REF-B', transactionStatus: 'Completed' })]),
    });
    assert.equal(later.updated, 1);
    assert.equal(later.statusChanges, 1);
    const stored = fake.state.stored.get('REF-B');
    assert.equal(stored.transaction_status, 'Completed');
    assert.equal(stored.previous_status, 'Pending');
  } finally {
    fake.restore();
  }
});

test('a refund that arrives in a later check is linked to the payment stored earlier', async () => {
  const fake = fakeDatabase();
  try {
    await runPayfeSync({ env: ENV, now: NOW, fetch: payfeReply([row({ referenceId: 'REF-PAY' })]) });
    const result = await runPayfeSync({
      env: ENV, now: new Date(NOW.getTime() + 5 * 60000),
      fetch: payfeReply([row({ referenceId: 'REF-BACK', transactionDateTime: '2026-12-21 16:58:00' })]),
    });
    assert.equal(result.inserted, 1);
    const refund = fake.state.stored.get('REF-BACK');
    assert.equal(refund.kind, 'refund');
    assert.equal(refund.refund_of_reference_id, 'REF-PAY');
    assert.equal(fake.state.stored.get('REF-PAY').kind, 'payment');
  } finally {
    fake.restore();
  }
});

test('when PayFe refuses, the check is recorded with a plain message and nothing is stored', async () => {
  const fake = fakeDatabase();
  const refused = async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ isSucceed: false, status: 'Failed', statusCode: 403, message: 'Forbidden' }) });
  try {
    const result = await runPayfeSync({ env: ENV, now: NOW, fetch: refused });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'IP_NOT_ALLOWED');
    assert.match(result.message, /allow-list/);
    assert.equal(fake.state.runs[0].ok, false);
    assert.equal(fake.state.runs[0].errorCode, 'IP_NOT_ALLOWED');
    assert.equal(fake.state.stored.size, 0);
    const everything = JSON.stringify(fake.state.queries);
    assert.ok(!everything.includes(ENV.PAYFE_API_KEY) && !everything.includes(ENV.PAYFE_REPORT_SIGNING_SECRET), 'keys are never written to the database');
  } finally {
    fake.restore();
  }
});

test('a second check while one is running is skipped', async () => {
  const fake = fakeDatabase();
  fake.state.lockHeld = true;
  try {
    const result = await runPayfeSync({ env: ENV, now: NOW, fetch: payfeReply([]) });
    assert.equal(result.skipped, true);
    assert.equal(fake.state.runs.length, 0);
  } finally {
    fake.restore();
  }
});

test('regular checks start 10 minutes before the last one ended; an hourly recheck covers 25 hours', async () => {
  const conn = (runs) => ({
    query: async (sql) => {
      const pick = (filter) => {
        const ends = runs.filter(filter).map((run) => run.end);
        return [[{ endedAt: ends.length ? ends.sort().at(-1) : null }]];
      };
      if (sql.includes("run_kind = 'recheck'")) return pick((run) => run.kind === 'recheck' && run.ok);
      return pick((run) => run.ok);
    },
  });
  const fresh = await chooseWindow(conn([]), NOW);
  assert.equal(fresh.kind, 'recheck');
  assert.equal(fresh.start.toISOString(), '2026-12-20T16:00:00.000Z');

  const afterRecheck = await chooseWindow(conn([
    { kind: 'recheck', ok: true, end: '2026-12-21 16:30:00' },
    { kind: 'regular', ok: true, end: '2026-12-21 16:55:00' },
  ]), NOW);
  assert.equal(afterRecheck.kind, 'regular');
  assert.equal(afterRecheck.start.toISOString(), '2026-12-21T16:45:00.000Z');
  assert.equal(afterRecheck.end.toISOString(), NOW.toISOString());

  const hourLater = await chooseWindow(conn([
    { kind: 'recheck', ok: true, end: '2026-12-21 15:59:00' },
    { kind: 'regular', ok: true, end: '2026-12-21 16:55:00' },
  ]), NOW);
  assert.equal(hourLater.kind, 'recheck');
});

test('linkStoredRefunds leaves the original payment alone', () => {
  const stored = new Map([['T1', { referenceId: 'R1' }]]);
  const [same, other] = linkStoredRefunds([
    { referenceId: 'R1', transactionId: 'T1', type: 'send', kind: 'payment', feeUsd: 0.07, netAmountUsd: 19.93, fees: [{}] },
    { referenceId: 'R2', transactionId: 'T1', type: 'send', kind: 'payment', feeUsd: 0, netAmountUsd: 20, fees: [] },
  ], stored);
  assert.equal(same.kind, 'payment');
  assert.equal(other.kind, 'refund');
  assert.equal(other.refundOfReferenceId, 'R1');
  assert.equal(other.netAmountUsd, null);
});

test('comparing with the CSV matches either PayFe ID and lists what differs', () => {
  const payfe = [
    { reference_id: 'R1', transaction_id: 'T1', phone: '12025550111', transaction_type: 'send', kind: 'payment', transaction_status: 'Completed', amount_usd: '20.00', fee_usd: '0.07', net_amount_usd: '19.93', occurred_at: '2026-12-21 10:00:00' },
    { reference_id: 'R2', transaction_id: 'T2', phone: '12025550112', transaction_type: 'send', kind: 'payment', transaction_status: 'Completed', amount_usd: '50.00', fee_usd: '0.07', net_amount_usd: '49.93', occurred_at: '2026-12-21 11:00:00' },
    { reference_id: 'R3', transaction_id: 'T3', phone: '12025550199', transaction_type: 'send', kind: 'payment', transaction_status: 'Completed', amount_usd: '5.00', fee_usd: '0.07', net_amount_usd: '4.93', occurred_at: '2026-12-21 12:00:00' },
    { reference_id: 'R4', transaction_id: 'T4', phone: '12025550111', transaction_type: 'send', kind: 'payment', transaction_status: 'Pending', amount_usd: '10.00', fee_usd: '0.00', net_amount_usd: '10.00', occurred_at: '2026-12-21 13:00:00' },
    { reference_id: 'R5', transaction_id: 'T5', phone: '12025550111', transaction_type: 'receive', kind: 'payment', transaction_status: 'Completed', amount_usd: '300.00', fee_usd: null, net_amount_usd: null, occurred_at: '2026-12-21 14:00:00' },
  ];
  const csv = [
    { transaction_id: 'T1', phone: '12025550111', transaction_amount: '20.00', transaction_status: 'Completed', occurred_at: '2026-12-21 10:00:00' },
    { transaction_id: 'R2', phone: '12025550112', transaction_amount: '55.00', transaction_status: 'Completed', occurred_at: '2026-12-21 11:00:00' },
    { transaction_id: 'X9', phone: '12025550113', transaction_amount: '7.00', transaction_status: 'Completed', occurred_at: '2026-12-21 15:00:00' },
  ];
  const members = new Set(['12025550111', '12025550112', '12025550113']);
  const result = compareSends(payfe, csv, members);

  assert.equal(result.payfe.sends, 4, 'receives (room paying out) are not sends');
  assert.equal(result.payfe.completed, 3);
  assert.equal(result.payfe.pending, 1);
  assert.equal(result.payfe.grossUsd, 75);
  assert.equal(result.payfe.feesUsd, 0.21);
  assert.equal(result.payfe.netUsd, 74.79);
  assert.equal(result.payfe.registeredPlayersNetUsd, 69.86);
  assert.equal(result.payfe.unregisteredSends, 1);
  assert.equal(result.csv.amountUsd, 82);
  assert.equal(result.matching.matched, 2);
  assert.deepEqual(result.matching.matchedBy, { transactionId: 1, referenceId: 1 });
  assert.equal(result.matching.differences.length, 1);
  assert.deepEqual(result.matching.differences[0].notes, ['amount']);
  assert.deepEqual(result.matching.payfeOnly.map((item) => [item.referenceId, item.registered]), [['R3', false], ['R4', true]]);
  assert.deepEqual(result.matching.csvOnly.map((item) => item.transactionId), ['X9']);
});

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('only the platform owner can open PayFe sync', async () => {
  const fake = fakeDatabase();
  const owner = signSupervisorToken({ id: 9, username: 'owner', is_master: 1, game_room_id: 1 });
  const other = signSupervisorToken({ id: 5, username: 'master', is_master: 1, game_room_id: 1 });
  try {
    await withServer(async (base) => {
      const none = await fetch(`${base}/api/payfe-sync/status`);
      assert.equal(none.status, 401);
      const denied = await fetch(`${base}/api/payfe-sync/status`, { headers: { Authorization: `Bearer ${other}` } });
      assert.equal(denied.status, 403);
      const deniedRun = await fetch(`${base}/api/payfe-sync/run`, { method: 'POST', headers: { Authorization: `Bearer ${other}` } });
      assert.equal(deniedRun.status, 403);
      const allowed = await fetch(`${base}/api/payfe-sync/status`, { headers: { Authorization: `Bearer ${owner}` } });
      assert.equal(allowed.status, 200);
      const body = await allowed.json();
      assert.equal(body.success, true);
      assert.equal(body.rooms[0].stored, 3);
      assert.equal(typeof body.configured, 'boolean');
      const badDates = await fetch(`${base}/api/payfe-sync/compare?roomId=1&from=2026-12-21&to=2026-12-01`, { headers: { Authorization: `Bearer ${owner}` } });
      assert.equal(badDates.status, 400);
    });
  } finally {
    fake.restore();
  }
});

test('switching PayFe rewards on checks the date and that PayFe is connected', async () => {
  const fake = fakeDatabase();
  const originalQuery = db.query;
  const owner = signSupervisorToken({ id: 9, username: 'owner', is_master: 1, game_room_id: 1 });
  const other = signSupervisorToken({ id: 5, username: 'master', is_master: 1, game_room_id: 1 });
  const put = (base, token, body) => fetch(`${base}/api/payfe-sync/rooms/1/rewards`, {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const saved = { PAYFE_API_KEY: process.env.PAYFE_API_KEY, PAYFE_REPORT_SIGNING_SECRET: process.env.PAYFE_REPORT_SIGNING_SECRET };
  // The first good check started at 11:22 Eastern on 20 December, so 21 December is the first whole day.
  const answer = db.query;
  const withRooms = async (sql, params) => {
    if (sql.includes('SELECT id, name FROM game_rooms WHERE id = ?')) return [[{ id: 1, name: 'Freeplay Kingz' }]];
    if (sql.includes('MIN(window_start_utc) AS fromUtc')) return [[{ fromUtc: '2026-12-20 16:22:03' }]];
    return answer(sql, params);
  };
  db.query = withRooms;
  db.getConnection = async () => ({ query: withRooms, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {} });
  try {
    await withServer(async (base) => {
      assert.equal((await put(base, other, { enabled: true, startDate: '2026-12-22' })).status, 403);

      delete process.env.PAYFE_API_KEY;
      const notConnected = await put(base, owner, { enabled: true, startDate: '2026-12-22' });
      assert.equal(notConnected.status, 409);

      Object.assign(process.env, ENV);
      const tooEarly = await put(base, owner, { enabled: true, startDate: '2026-12-20' });
      assert.equal(tooEarly.status, 400);
      const body = await tooEarly.json();
      assert.equal(body.code, 'TOO_EARLY');
      assert.equal(body.earliestStartDate, '2026-12-21');

      assert.equal((await put(base, owner, { enabled: 'yes' })).status, 400);
      const on = await put(base, owner, { enabled: true, startDate: '2026-12-21' });
      assert.equal(on.status, 200);
      assert.ok(fake.state.queries.some((query) => query.sql.includes('INSERT INTO game_room_payfe_rewards') && query.params[1] === 1 && query.params[2] === '2026-12-21'));
      assert.ok(fake.state.queries.some((query) => query.sql.includes('INSERT INTO audit_logs') || query.sql.includes('audit_logs')));
    });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    db.query = originalQuery;
    fake.restore();
  }
});

// ---- Pre-launch checks (fake PayFe, fictional 555 phone numbers) ----

test('after an outage longer than 25 hours, checks catch up piece by piece with no gap', async () => {
  const runs = [{ kind: 'recheck', ok: true, end: '2026-12-18 09:00:00' }];
  const conn = {
    query: async (sql) => {
      const pick = (filter) => {
        const ends = runs.filter(filter).map((run) => run.end);
        return [[{ endedAt: ends.length ? ends.sort().at(-1) : null }]];
      };
      if (sql.includes("run_kind = 'recheck'")) return pick((run) => run.kind === 'recheck' && run.ok);
      return pick((run) => run.ok);
    },
  };
  const windows = [];
  for (let i = 0; i < 10; i += 1) {
    const window = await chooseWindow(conn, NOW);
    windows.push(window);
    runs.push({ kind: window.kind, ok: true, end: window.end.toISOString().slice(0, 19).replace('T', ' ') });
    if (!window.catchUp) break;
  }
  const catchUps = windows.filter((window) => window.catchUp);
  assert.equal(catchUps.length, 3, '3.3 days missed -> three 25-hour pieces');
  assert.equal(catchUps[0].start.toISOString(), '2026-12-18T08:50:00.000Z', 'starts 10 minutes before the last good check ended');
  for (let i = 1; i < windows.length; i += 1) {
    assert.ok(windows[i].start <= windows[i - 1].end, `piece ${i} overlaps the one before, so nothing is skipped`);
  }
  for (const window of catchUps) assert.equal(window.end - window.start, 25 * 3600000);
  const last = windows.at(-1);
  assert.equal(last.catchUp, undefined);
  assert.equal(last.end.toISOString(), NOW.toISOString(), 'once caught up, checks run to now again');
});

test('a refund that comes back later as "Receive" or without the room tag is linked, but only on the same phone', async () => {
  const fake = fakeDatabase();
  try {
    await runPayfeSync({ env: ENV, now: NOW, fetch: payfeReply([row({ referenceId: 'REF-PAY', transactionId: '1000000000077' })]) });
    const later = new Date(NOW.getTime() + 30 * 3600000);
    const result = await runPayfeSync({
      env: ENV, now: later,
      fetch: payfeReply([
        // The refund to the player: another type, no room code.
        row({ referenceId: 'REF-REFUND', transactionId: '1000000000077', transactionType: 'Receive', transactionSystem: 'PayFe', grName: null, transactionDateTime: '2026-12-22 20:00:00' }),
        // Someone else's row on the same ID: never taken for a refund.
        row({ referenceId: 'REF-OTHER', transactionId: '1000000000077', phoneNumber: '+12025550199', transactionType: 'Receive', transactionSystem: 'PayFe', grName: null, transactionDateTime: '2026-12-22 20:00:00' }),
        // A fee row on the same ID is not a refund either.
        row({ referenceId: 'REF-FEE', transactionId: '1000000000077', transactionType: 'Security Fee', isFee: true, transactionSystem: 'PayFe', grName: null, amountUsd: 0.07, transactionDateTime: '2026-12-22 20:00:00' }),
      ]),
    });
    assert.equal(result.ok, true);
    const refund = fake.state.stored.get('REF-REFUND');
    assert.equal(refund.kind, 'refund');
    assert.equal(refund.refund_of_reference_id, 'REF-PAY');
    assert.equal(refund.game_room_id, 1);
    assert.equal(fake.state.stored.has('REF-OTHER'), false);
    assert.equal(fake.state.stored.has('REF-FEE'), false);
    assert.equal(fake.state.stored.get('REF-PAY').kind, 'payment');
  } finally {
    fake.restore();
  }
});

test('a reply PayFe cut short keeps nothing and is retried on the next check', async () => {
  const fake = fakeDatabase({ runs: [{ id: 0, kind: 'recheck', ok: true, end: '2026-12-21 16:40:00' }] });
  const cutShort = async () => ({
    ok: true, status: 200,
    text: async () => JSON.stringify({ isSucceed: true, status: 'Success', statusCode: 200, apiData: { count: 3, transactions: [row({})] } }),
  });
  try {
    const result = await runPayfeSync({ env: ENV, now: NOW, fetch: cutShort });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'INCOMPLETE');
    assert.equal(fake.state.stored.size, 0);
    const failed = fake.state.runs[1];
    assert.equal(failed.ok, false);
    const retried = await runPayfeSync({ env: ENV, now: new Date(NOW.getTime() + 5 * 60000), fetch: payfeReply([row({})]) });
    assert.equal(retried.ok, true);
    assert.equal(fake.state.runs[2].start, failed.start, 'the retry asks for the same period again');
    assert.equal(failed.start, '2026-12-21 16:30:00');
    assert.equal(fake.state.stored.size, 1);
  } finally {
    fake.restore();
  }
});

test('when saving fails, the log and the result hold no phone numbers, IDs or query text', async () => {
  const fake = fakeDatabase();
  fake.state.failOn = 'INSERT INTO payfe_transactions';
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.map(String).join(' '));
  try {
    const result = await runPayfeSync({ env: ENV, now: NOW, fetch: payfeReply([row({})]) });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'SERVER_ERROR');
    const everything = logged.join('\n') + JSON.stringify(result) + JSON.stringify(fake.state.runs);
    assert.ok(logged.length >= 1);
    for (const secret of ['12025550111', '2025550111', 'REF-1', 'VALUES', ENV.PAYFE_API_KEY, ENV.PAYFE_REPORT_SIGNING_SECRET]) {
      assert.ok(!everything.includes(secret), `"${secret}" must not appear`);
    }
    assert.match(logged[0], /ER_DUP_ENTRY/);
  } finally {
    console.error = originalError;
    fake.restore();
  }
});

test('safeError hides numbers and quoted values and never includes the query', () => {
  const error = Object.assign(new Error("Cannot add row for phone '+1 202-555-0111' (ref 9000000000001)"), { code: 'ER_NO_REFERENCED_ROW_2', sql: 'SELECT * FROM x WHERE phone = 12025550111' });
  const line = safeError(error);
  assert.ok(line.startsWith('ER_NO_REFERENCED_ROW_2: '));
  assert.ok(!/0111|9000000000001|SELECT/.test(line), line);
  assert.equal(safeError(undefined), 'Error');
});

test('PayFe sync needs a valid, unexpired platform-owner sign-in', async () => {
  const fake = fakeDatabase();
  const secret = process.env.JWT_SECRET;
  const expired = jwt.sign({ id: 9, username: 'owner', gameRoomId: 1, role: 'supervisor', exp: Math.floor(Date.now() / 1000) - 60 }, secret);
  const forged = jwt.sign({ id: 9, username: 'owner', gameRoomId: 1, role: 'supervisor' }, 'not-the-server-secret');
  const customer = jwt.sign({ phone: '12025550111', gameRoomId: 1, role: 'customer' }, secret, { expiresIn: '1h' });
  try {
    await withServer(async (base) => {
      for (const [label, token] of [['expired', expired], ['forged', forged], ['garbage', 'abc.def.ghi'], ['player', customer]]) {
        for (const [method, path] of [['GET', 'status'], ['POST', 'run'], ['GET', 'transactions?roomId=1'], ['PUT', 'rooms/1/rewards']]) {
          const response = await fetch(`${base}/api/payfe-sync/${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: method === 'PUT' ? '{"enabled":false}' : undefined });
          assert.ok([401, 403].includes(response.status), `${label} ${method} ${path} -> ${response.status}`);
          const text = await response.text();
          assert.ok(!text.includes('Error:') && !text.includes(' at '), 'no stack traces in error replies');
        }
      }
    });
    assert.equal(fake.state.runs.length, 0, 'nothing ran');
  } finally {
    fake.restore();
  }
});

// End-to-end PayFe tests against a real, empty MySQL database: fake PayFe replies go through the
// sync, into payfe_transactions, through the rewards step into transactions, tiers and mission
// points, and are checked against amounts worked out by hand.
//
// It only runs when pointed at a throwaway database whose name ends in "_it" or "_test", because
// it empties the tables it uses:
//   PAYFE_IT=1 DB_HOST=127.0.0.1 DB_PORT=… DB_USER=… DB_PASSWORD=… DB_NAME=p4p_payfe_it node --test payfeIntegration.test.js
// (run "node database/migrate.js" with the same settings first). Every phone number is a
// fictional 555 number and every transaction ID starts with FAKE.

const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert/strict');

const enabled = process.env.PAYFE_IT === '1';
const safeName = /_(it|test)$/.test(String(process.env.DB_NAME || ''));

if (!enabled || !safeName) {
  test('PayFe end-to-end tests (set PAYFE_IT=1 and a DB_NAME ending in _it or _test)', { skip: true }, () => {});
} else {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'payfe-integration-secret';
  const db = require('./db');
  const transactionService = require('./transactionService');
  const { runPayfeSync } = require('./payfeSync');
  const { applyPayfeRewards } = require('./payfeRewards');
  const { getPointsSummary } = require('./gameCredit');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');

  const ENV = { PAYFE_API_KEY: 'fake-key', PAYFE_REPORT_SIGNING_SECRET: 'ZmFrZS1zZWNyZXQ=' };
  const ROOM = '6326749';
  const ROOM2 = '7000001';
  const A = '12025550101'; // approved, room 1
  const B = '12025550102'; // approved, room 1
  const C = '12025550103'; // approved, room 2 only
  const U = '12025550104'; // never registered
  const P = '12025550105'; // application still pending review, room 1
  const D = '12025550106'; // approved, room 1, but no app login
  const actor = { id: 1, username: 'it-owner', role: 'supervisor', gameRoomId: 1 };
  let clock = new Date('2026-12-22T12:00:00Z');
  const tick = () => { clock = new Date(clock.getTime() + 5 * 60000); return clock; };

  const payfeRow = (fields) => ({
    phoneNumber: `+${A}`, transactionType: 'Send', isFee: false, amountSats: 1000,
    transactionStatus: 'Completed', transactionSystem: 'BCS', grName: ROOM, ...fields,
  });
  const fee = (transactionId, phone, amountUsd, referenceId) => ({
    phoneNumber: `+${phone}`, transactionId, referenceId, transactionType: 'Security Fee', isFee: true,
    transactionDateTime: '2026-12-21 15:00:01', amountUsd, amountSats: 150, transactionStatus: 'Completed',
    transactionSystem: 'PayFe', grName: null,
  });
  const reply = (rows) => async () => ({
    ok: true, status: 200,
    text: async () => JSON.stringify({ isSucceed: true, status: 'Success', statusCode: 200, apiData: { count: rows.length, transactions: rows } }),
  });
  const sync = (rows, options = {}) => runPayfeSync({ env: ENV, now: tick(), fetch: Array.isArray(rows) ? reply(rows) : rows, ...options });

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const usage = (phone) => one('SELECT lifetime_transaction_volume AS volume, send_total, receive_total, reward_tier AS tier, transaction_count FROM customer_usage WHERE phone = ? AND game_room_id = 1', [phone]);
  const points = async (phone) => Number((await one('SELECT COALESCE(SUM(points), 0) AS p FROM customer_points_ledger WHERE phone = ? AND game_room_id = 1', [phone])).p);
  // 100 points for $1, so a point for each cent.
  const cashback = async (phone) => Number((await one('SELECT COALESCE(SUM(amount), 0) * 100 AS p FROM cashback_deposits WHERE phone = ? AND game_room_id = 1', [phone])).p);
  const rewardRows = async () => (await db.query("SELECT transaction_id, phone, transaction_amount, transaction_status, source FROM transactions WHERE game_room_id = 1 ORDER BY transaction_id"))[0];

  // Independent check: every player's stored volume equals the sum of their completed room sends,
  // no transaction is stored twice, and points earned equal the ledger and the cashback.
  async function reconcile() {
    const [mismatches] = await db.query(`
      SELECT u.phone, u.game_room_id, u.lifetime_transaction_volume AS kept_volume,
             COALESCE((SELECT SUM(t.transaction_amount) FROM transactions t
               WHERE t.phone = u.phone AND t.game_room_id = u.game_room_id AND LOWER(t.transaction_type) = 'send'
                 AND LOWER(t.transaction_status) = 'completed' AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL), 0) AS expected
      FROM customer_usage u HAVING kept_volume <> expected`);
    const [[dupes]] = await db.query('SELECT COUNT(*) - COUNT(DISTINCT game_room_id, transaction_id) AS n FROM transactions');
    const [[payfeDupes]] = await db.query("SELECT COUNT(*) AS n FROM (SELECT transaction_id FROM payfe_transactions WHERE kind = 'payment' AND transaction_type = 'send' GROUP BY game_room_id, transaction_id HAVING COUNT(*) > 1) d");
    for (const phone of [A, B]) {
      const summary = await getPointsSummary(phone, 1);
      assert.equal(summary.earned, await points(phone) + await cashback(phone), `points summary matches the ledger and the cashback for ${phone}`);
    }
    assert.deepEqual(mismatches, [], 'every stored volume matches its transactions');
    assert.equal(Number(dupes.n), 0, 'no transaction stored twice');
    assert.equal(Number(payfeDupes.n), 0, 'no PayFe payment stored twice');
  }

  test.before(async () => {
    // Mission points only go to recent mission days, so the tests run on a fixed date.
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T12:00:00Z') });
    for (const table of ['customer_points_ledger', 'cashback_deposits', 'cashback_payments', 'game_credit_requests', 'notifications', 'transactions', 'customer_usage',
      'payfe_transactions', 'payfe_sync_runs', 'game_room_payfe_rewards', 'daily_missions', 'applications', 'customers']) {
      await db.query(`DELETE FROM ${table}`);
    }
    await db.query("INSERT IGNORE INTO game_rooms (id, room_code, name) VALUES (2, ?, 'FAKE Second Room')", [ROOM2]);
    await db.query("DELETE FROM supervisors WHERE username = 'fake-owner'");
    // Everyone signs up on 1 Dec, before every test deposit, unless a test says otherwise.
    const application = (phone, room, status, signedUpUtc = '2026-12-01 00:00:00') => db.query(
      `INSERT INTO applications (phone, profile_id, name, email, status, submitted_at, signed_up_at_utc, game_room_id, id_needed)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, 0)`,
      [phone, `FAKE-${phone}`, `FAKE Player ${phone.slice(-2)}`, `fake${phone}@example.test`, status, signedUpUtc, room],
    );
    await application(A, 1, 'approved');
    await application(B, 1, 'approved');
    await application(C, 2, 'approved');
    await application(P, 1, 'pending_review');
    await application(D, 1, 'approved');
    for (const phone of [A, B, C]) await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'not-a-real-hash')", [phone]);
    await db.query(`INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES
      ('FAKE one deposit', 'test', 'Transaction Count', 1, 100, 'Active', 1),
      ('FAKE three deposits', 'test', 'Transaction Count', 3, 300, 'Active', 1)`);
    await db.query('UPDATE game_credit_settings SET points_per_dollar = 100, claim_day = NULL WHERE game_room_id = 1');
    await db.query(`INSERT INTO cashback_settings (game_room_id, enabled, bronze_rate, start_date) VALUES (1, 1, 1, '2026-12-01')
      ON DUPLICATE KEY UPDATE enabled = 1, bronze_rate = 1, start_date = '2026-12-01'`);
  });

  test.after(async () => { mock.timers.reset(); await db.end(); });

  test('1. before switching on: a CSV row is counted at its before-fee amount', async () => {
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      `+${A},FAKE-T1,Send,2026-12-21 10:00:00 EST,100.00,1000,Completed,BCS,${ROOM}`,
    ].join('\n');
    const result = await transactionService.importTransactions(csv, actor, 1);
    assert.equal(result.totals.imported, 1);
    assert.equal(Number((await usage(A)).volume), 100);
    // PayFe checks alone change nothing while the room still uses the CSV.
    const check = await sync([payfeRow({ transactionId: 'FAKE-T1', referenceId: 'R-T1', transactionDateTime: '2026-12-21 15:00:00', amountUsd: 100 })]);
    assert.equal(check.ok, true);
    assert.deepEqual(check.rewards, []);
    assert.equal(Number((await usage(A)).volume), 100);
  });

  test('2. end to end: fetch -> filter -> fees -> rewards, matching amounts worked out by hand', async () => {
    await db.query("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by, before_fees_from) VALUES (1, 1, '2026-12-21', 'it-owner', '2026-12-28 12:00:00')");
    const rows = [
      payfeRow({ transactionId: 'FAKE-T1', referenceId: 'R-T1', transactionDateTime: '2026-12-21 15:00:00', amountUsd: 100 }),
      fee('FAKE-T1', A, 0.07, 'R-T1-F'),
      payfeRow({ transactionId: 'FAKE-T2', referenceId: 'R-T2', transactionDateTime: '2026-12-21 15:10:00', amountUsd: 50 }),
      fee('FAKE-T2', A, 0.07, 'R-T2-F1'), fee('FAKE-T2', A, 0.84, 'R-T2-F2'),
      payfeRow({ transactionId: 'FAKE-T3', referenceId: 'R-T3', transactionDateTime: '2026-12-21 15:20:00', amountUsd: 25, transactionStatus: 'Pending' }),
      payfeRow({ transactionId: 'FAKE-T4', referenceId: 'R-T4', transactionDateTime: '2026-12-21 16:00:00', amountUsd: 500, transactionType: 'Receive' }),
      // Exactly midnight Eastern on the start date: counts. One second earlier: does not.
      payfeRow({ transactionId: 'FAKE-T0', referenceId: 'R-T0', transactionDateTime: '2026-12-21 05:00:00', amountUsd: 1 }),
      payfeRow({ transactionId: 'FAKE-TX', referenceId: 'R-TX', transactionDateTime: '2026-12-21 04:59:59', amountUsd: 77 }),
      payfeRow({ phoneNumber: `+${B}`, transactionId: 'FAKE-T5', referenceId: 'R-T5', transactionDateTime: '2026-12-21 17:00:00', amountUsd: 5000.07 }),
      fee('FAKE-T5', B, 0.07, 'R-T5-F'),
      payfeRow({ phoneNumber: `+${B}`, transactionId: 'FAKE-T6', referenceId: 'R-T6', transactionDateTime: '2026-12-21 17:05:00', amountUsd: 10, transactionStatus: 'Failed' }),
      payfeRow({ phoneNumber: `+${C}`, transactionId: 'FAKE-T7', referenceId: 'R-T7', transactionDateTime: '2026-12-21 17:10:00', amountUsd: 30, grName: ROOM2 }),
      payfeRow({ phoneNumber: `+${U}`, transactionId: 'FAKE-T8', referenceId: 'R-T8', transactionDateTime: '2026-12-21 17:15:00', amountUsd: 40 }),
      payfeRow({ phoneNumber: `+${P}`, transactionId: 'FAKE-T9', referenceId: 'R-T9', transactionDateTime: '2026-12-21 17:20:00', amountUsd: 15 }),
      payfeRow({ transactionId: 'FAKE-TN', referenceId: 'R-TN', transactionDateTime: '2026-12-21 17:25:00', amountUsd: 9, transactionSystem: 'OTHER', grName: null }),
      payfeRow({ phoneNumber: `+${D}`, transactionId: 'FAKE-TD', referenceId: 'R-TD', transactionDateTime: '2026-12-21 17:30:00', amountUsd: 20 }),
    ];
    const result = await sync(rows);
    assert.equal(result.ok, true);
    assert.equal(result.rewards[0].gameRoomId, 1);

    // By hand: A = 99.93 (100 - 0.07) + 49.09 (50 - 0.07 - 0.84) + 1.00 = 150.02; T3 is Pending,
    // T4 is a payout, TX is before the start date. B = 5000.07 - 0.07 = 5000.00, exactly Silver.
    const a = await usage(A);
    assert.equal(Number(a.volume), 150.02);
    assert.equal(Number(a.receive_total), 500);
    assert.equal(a.tier, 'Bronze');
    const b = await usage(B);
    assert.equal(Number(b.volume), 5000);
    assert.equal(b.tier, 'Silver');

    const stored = await rewardRows();
    assert.deepEqual(stored.map((r) => r.transaction_id), ['FAKE-T0', 'FAKE-T1', 'FAKE-T2', 'FAKE-T3', 'FAKE-T4', 'FAKE-T5', 'FAKE-T6', 'FAKE-TD']);
    const t1 = stored.find((r) => r.transaction_id === 'FAKE-T1');
    assert.deepEqual([t1.transaction_amount, t1.source], ['99.93', 'payfe'], 'the earlier CSV row was replaced, not added to');
    assert.ok(!stored.some((r) => [C, U, P].includes(r.phone)), 'other rooms, unregistered and unapproved players get nothing');
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM payfe_transactions WHERE transaction_id IN ('FAKE-T8','FAKE-T9')")).n), 2, 'they are still kept for the check page');
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM payfe_transactions WHERE game_room_id = 2")).n), 1);

    // Missions by mission day (5 AM to 5 AM Eastern): T0 at midnight belongs to 20 Dec, T1 and
    // T2 to 21 Dec. A: "one deposit" on both days = 200. B: one completed deposit = 100.
    assert.equal(await points(A), 200);
    assert.equal(await points(B), 100);
    // D has no app login: the deposit counts for the tier, no points, and the check says so.
    assert.equal(Number((await usage(D)).volume), 20);
    assert.equal(await points(D), 0);
    assert.equal(result.rewards[0].noLoginPlayers, 1);
    await reconcile();
  });

  test('2b. the PayFe Sync page counts approved players with deposits but no app login', async () => {
    const [created] = await db.query(
      "INSERT INTO supervisors (full_name, username, email, password_hash, is_platform_owner, is_active, game_room_id) VALUES ('FAKE Owner', 'fake-owner', 'owner@example.test', 'not-a-real-hash', 1, 1, 1)",
    );
    const token = signSupervisorToken({ id: created.insertId, username: 'fake-owner', game_room_id: 1 });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/payfe-sync/status`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(response.status, 200);
      const body = await response.json();
      const rooms = new Map(body.rooms.map((room) => [room.id, room.playersWithoutLogin]));
      assert.equal(rooms.get(1), 1, 'D only: A and B have logins, U is not registered, P is not approved');
      assert.equal(rooms.get(2), 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('3. checking the same transactions again changes nothing', async () => {
    const before = { rows: await rewardRows(), a: await usage(A), points: await points(A), notes: (await one('SELECT COUNT(*) AS n FROM notifications')).n };
    const rows = [
      payfeRow({ transactionId: 'FAKE-T1', referenceId: 'R-T1', transactionDateTime: '2026-12-21 15:00:00', amountUsd: 100 }),
      fee('FAKE-T1', A, 0.07, 'R-T1-F'),
      payfeRow({ transactionId: 'FAKE-T1', referenceId: 'R-T1', transactionDateTime: '2026-12-21 15:00:00', amountUsd: 100 }),
    ];
    for (let i = 0; i < 3; i += 1) assert.equal((await sync(rows)).ok, true);
    assert.deepEqual(await rewardRows(), before.rows);
    assert.deepEqual(await usage(A), before.a);
    assert.equal(await points(A), before.points);
    assert.equal((await one('SELECT COUNT(*) AS n FROM notifications')).n, before.notes, 'no repeated notifications');
  });

  test('4. a CSV upload after switching on leaves out rows from the start date', async () => {
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      `+${A},FAKE-T2,Send,2026-12-21 10:10:00 EST,50.00,1000,Completed,BCS,${ROOM}`,
      `+${A},FAKE-NEW,Send,2026-12-21 11:00:00 EST,999.00,1000,Completed,BCS,${ROOM}`,
    ].join('\n');
    const result = await transactionService.importTransactions(csv, actor, 1);
    assert.equal(result.totals.imported, 0);
    assert.equal(result.totals.fromPayfe, 2);
    assert.equal(Number((await usage(A)).volume), 150.02);
  });

  test('5. Pending -> Completed counts, Pending -> Expired never does, a refund stops a payment counting', async () => {
    const rows = [
      payfeRow({ transactionId: 'FAKE-T3', referenceId: 'R-T3', transactionDateTime: '2026-12-21 15:20:00', amountUsd: 25, transactionStatus: 'Completed' }),
      payfeRow({ transactionId: 'FAKE-T10', referenceId: 'R-T10', transactionDateTime: '2026-12-21 15:30:00', amountUsd: 12, transactionStatus: 'Pending' }),
      // B's 5000.07 comes back as a refund on the same ID, labelled "Receive" with no room tag.
      payfeRow({ phoneNumber: `+${B}`, transactionId: 'FAKE-T5', referenceId: 'R-T5-BACK', transactionDateTime: '2026-12-21 20:00:00', amountUsd: 5000.07, transactionType: 'Receive', transactionSystem: 'PayFe', grName: null }),
    ];
    assert.equal((await sync(rows)).ok, true);
    // By hand: A = 150.02 + 25.00 = 175.02; A now has 3 deposits on 21 Dec -> +300 points.
    assert.equal(Number((await usage(A)).volume), 175.02);
    assert.equal(await points(A), 500);
    const b = await usage(B);
    assert.equal(Number(b.volume), 0);
    assert.equal(b.tier, 'Bronze', 'tier drops back after the refund');
    assert.equal((await one("SELECT transaction_status AS s FROM transactions WHERE transaction_id = 'FAKE-T5'")).s, 'Refunded');
    // B's only deposit that day was refunded, so its "one deposit" points are taken back.
    assert.equal(await points(B), 0);
    const notice = await one("SELECT title, message FROM notifications WHERE recipient_id = ? AND title = 'Mission reward removed'", [B]);
    assert.ok(notice, 'B is told');
    assert.match(notice.message, /refunded.*FAKE one deposit.*100 points/);
    const runDetails = JSON.parse((await one('SELECT details_json AS d FROM payfe_sync_runs ORDER BY id DESC LIMIT 1')).d);
    assert.deepEqual(runDetails.rewards[0].missionsRemoved.map((m) => [m.phone, m.points, m.transactionIds]), [[B, 100, ['FAKE-T5']]], 'the check records what was taken back and why');
    assert.equal(await points(A), 500, 'A is untouched');

    rows[1] = { ...rows[1], transactionStatus: 'Expired' };
    assert.equal((await sync(rows)).ok, true);
    assert.equal((await one("SELECT transaction_status AS s FROM transactions WHERE transaction_id = 'FAKE-T10'")).s, 'Expired');
    assert.equal(Number((await usage(A)).volume), 175.02);
    await reconcile();
  });

  test('6. PayFe timing out, refusing or cutting a reply short changes nothing; the next check recovers', async () => {
    const before = await rewardRows();
    const timeout = async () => { const error = new Error('The operation was aborted due to timeout'); error.name = 'TimeoutError'; throw error; };
    const slowDown = async () => ({ ok: false, status: 429, text: async () => '{"isSucceed":false,"status":"Failed","statusCode":429,"message":"Too many requests"}' });
    const cutShort = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ isSucceed: true, status: 'Success', apiData: { count: 2, transactions: [payfeRow({ transactionId: 'FAKE-T11', referenceId: 'R-T11', transactionDateTime: '2026-12-21 21:00:00', amountUsd: 10 })] } }) });
    const garbage = async () => ({ ok: true, status: 200, text: async () => '<html>maintenance</html>' });
    for (const [fetch, code] of [[timeout, 'NETWORK'], [slowDown, 'RATE_LIMITED'], [cutShort, 'INCOMPLETE'], [garbage, 'BAD_RESPONSE']]) {
      const result = await sync(fetch);
      assert.equal(result.ok, false);
      assert.equal(result.code, code);
    }
    assert.deepEqual(await rewardRows(), before);
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM payfe_transactions WHERE transaction_id = 'FAKE-T11'")).n), 0);
    const failedRuns = (await db.query('SELECT error_code FROM payfe_sync_runs WHERE ok = 0 ORDER BY id DESC LIMIT 4'))[0].map((r) => r.error_code);
    assert.deepEqual(failedRuns, ['BAD_RESPONSE', 'INCOMPLETE', 'RATE_LIMITED', 'NETWORK']);

    const lastGood = (await one('SELECT MAX(window_end_utc) AS e FROM payfe_sync_runs WHERE ok = 1')).e;
    const recovered = await sync([payfeRow({ transactionId: 'FAKE-T11', referenceId: 'R-T11', transactionDateTime: '2026-12-21 21:00:00', amountUsd: 10 })]);
    assert.equal(recovered.ok, true);
    const run = await one('SELECT window_start_utc AS s FROM payfe_sync_runs WHERE id = ?', [recovered.runId]);
    assert.ok(run.s <= lastGood, 'the recovering check starts before the last good one ended, so the failed time is covered');
    assert.equal(Number((await usage(A)).volume), 185.02);
    await reconcile();
  });

  test('7. a failure half-way through rewards undoes all of that step, and the next check finishes it', async () => {
    const before = { rows: await rewardRows(), a: await usage(A), b: await usage(B), pa: await points(A) };
    const original = transactionService.refreshPlayerRewards;
    let calls = 0;
    transactionService.refreshPlayerRewards = async (...args) => {
      calls += 1;
      if (calls === 2) throw new Error("Simulated crash for player '12025550102'");
      return original(...args);
    };
    const quiet = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args.join(' '));
    const rows = [
      payfeRow({ transactionId: 'FAKE-T12', referenceId: 'R-T12', transactionDateTime: '2026-12-21 22:00:00', amountUsd: 20 }),
      payfeRow({ phoneNumber: `+${B}`, transactionId: 'FAKE-T13', referenceId: 'R-T13', transactionDateTime: '2026-12-21 22:05:00', amountUsd: 30 }),
    ];
    let result;
    try {
      result = await sync(rows);
    } finally {
      transactionService.refreshPlayerRewards = original;
      console.error = quiet;
    }
    assert.equal(result.ok, true, 'the check itself is kept');
    assert.match(result.rewards[0].error, /failed/);
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM payfe_transactions WHERE transaction_id IN ('FAKE-T12','FAKE-T13')")).n), 2);
    assert.deepEqual(await rewardRows(), before.rows, 'no half-written rewards: player A\'s update was undone too');
    assert.deepEqual(await usage(A), before.a);
    assert.deepEqual(await usage(B), before.b);
    assert.ok(!logged.join('\n').includes('12025550102'), 'the log does not hold the phone number');

    assert.equal((await sync(rows)).ok, true);
    assert.equal(Number((await usage(A)).volume), 205.02);
    assert.equal(Number((await usage(B)).volume), 30);
    assert.equal(await points(B), 100, 'a new deposit the same day earns the mission again');
    await reconcile();
  });

  test('8. two checks at once: one runs, the other is skipped', async () => {
    const rows = [payfeRow({ transactionId: 'FAKE-T14', referenceId: 'R-T14', transactionDateTime: '2026-12-21 23:00:00', amountUsd: 5 })];
    const slowReply = async () => { await new Promise((resolve) => setTimeout(resolve, 300)); return reply(rows)(); };
    const results = await Promise.all([sync(slowReply), sync(slowReply), sync(slowReply)]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(results.filter((r) => r.code === 'BUSY').length, 2);
    assert.equal(Number((await usage(A)).volume), 210.02);
    await reconcile();
  });

  test('9. two reward steps racing on separate connections never count a payment twice', async (t) => {
    await db.query(`INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind,
      transaction_status, transaction_system, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd, fee_usd, net_amount_usd, first_seen_at, last_changed_at)
      VALUES ('R-T15', 'FAKE-T15', 1, ?, 'send', 'payment', 'Completed', 'BCS', ?, '2026-12-21 23:30:00', '2026-12-21 18:30:00', 40, 0, 40, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, [A, ROOM]);
    const race = async () => {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await applyPayfeRewards(conn, 1);
        await conn.commit();
        return 'ok';
      } catch (error) {
        await conn.rollback();
        return error.code || error.message;
      } finally {
        conn.release();
      }
    };
    const outcomes = await Promise.all([race(), race(), race()]);
    t.diagnostic(`outcomes: ${JSON.stringify(outcomes)}`);
    assert.ok(outcomes.includes('ok'), JSON.stringify(outcomes));
    assert.equal(Number((await usage(A)).volume), 250.02, `counted once (${JSON.stringify(outcomes)})`);
    await reconcile();
  });

  test('10. points cannot be spent twice by two requests at the same moment', async () => {
    // A has 500 points from missions and less than 500 from cashback; at 100 points per dollar a $5 credit costs 500.
    const token = signCustomerToken(A, 1);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const ask = () => fetch(`${base}/api/game-credit/me/requests`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: 5, game: 'Golden Dragon', gameUsername: 'FAKE-user' }),
      }).then((r) => r.status);
      const statuses = await Promise.all([ask(), ask(), ask()]);
      assert.deepEqual(statuses.sort(), [201, 409, 409]);
      const summary = await getPointsSummary(A, 1);
      assert.deepEqual([summary.held, summary.available], [500, await cashback(A)]);
      assert.ok(await cashback(A) > 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('11. a player only ever sees their own transactions in their own room', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = (token, path = '/api/customer/transactions') => fetch(`${base}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    try {
      const mine = await (await get(signCustomerToken(B, 1))).json();
      assert.ok(mine.transactions.length > 0);
      assert.ok(mine.transactions.every((t) => ['FAKE-T5', 'FAKE-T6', 'FAKE-T13'].includes(t.transaction_id)), JSON.stringify(mine.transactions.map((t) => t.transaction_id)));
      const otherRoom = await get(signCustomerToken(C, 1));
      assert.ok([401, 403, 404].includes(otherRoom.status), `a room-2 player asking for room 1 gets nothing (${otherRoom.status})`);
      assert.equal((await get(null)).status, 401);
      assert.ok([401, 403].includes((await get(signCustomerToken(B, 1), '/api/payfe-sync/status')).status), 'players cannot open PayFe sync');
      assert.ok([401, 403].includes((await get(signCustomerToken(B, 1), '/api/supervisor/transactions')).status), 'players cannot list everyone');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('11b. a refund that still leaves the target met, or a target raised since, takes nothing back', async () => {
    const before = { points: await points(A), notes: (await one("SELECT COUNT(*) AS n FROM notifications WHERE title = 'Mission reward removed'")).n };
    // A has 7 deposits on 21 Dec: one refund leaves 6, still at least 3.
    const refundT3 = payfeRow({ transactionId: 'FAKE-T3', referenceId: 'R-T3-BACK', transactionDateTime: '2026-12-22 01:00:00', amountUsd: 25 });
    assert.equal((await sync([refundT3])).ok, true);
    assert.equal(await points(A), before.points);
    // The target goes up to 10 after the points were earned: a refund now (6 -> 5) was never
    // what made the day count, so those points stay too.
    await db.query("UPDATE daily_missions SET target = 10 WHERE title = 'FAKE three deposits'");
    const refundT2 = payfeRow({ transactionId: 'FAKE-T2', referenceId: 'R-T2-BACK', transactionDateTime: '2026-12-22 01:10:00', amountUsd: 50 });
    assert.equal((await sync([refundT2])).ok, true);
    await db.query("UPDATE daily_missions SET target = 3 WHERE title = 'FAKE three deposits'");
    assert.equal(await points(A), before.points);
    assert.equal((await one("SELECT COUNT(*) AS n FROM notifications WHERE title = 'Mission reward removed'")).n, before.notes);
    assert.equal(Number((await usage(A)).volume), 175.93, "250.02 - 25.00 - 49.09");
    await reconcile();
  });

  test('12a. normal checks only touch what changed; approving a player picks up their earlier deposits', async () => {
    const { decideApplication } = require('./signupService');
    // Nothing new from PayFe: nothing is flagged, so the rewards step reads nothing.
    const quiet = await sync([]);
    assert.equal(quiet.rewards[0].mode, 'changes');
    assert.equal(quiet.rewards[0].players, 0);
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM payfe_transactions WHERE game_room_id = 1 AND rewards_pending = 1')).n), 0);

    // P's 15.00 deposit was saved in test 2 while P was still waiting for approval.
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM transactions WHERE transaction_id = 'FAKE-T9'")).n), 0);
    await db.query("UPDATE applications SET player_id = 905, player_mobile_id = 'FAKE-M-05' WHERE phone = ? AND game_room_id = 1", [P]);
    const approved = await decideApplication(`+${P}`, 1, 'approved', 'FAKE reviewer');
    assert.equal(approved.success, true);
    const after = await sync([]);
    assert.equal(after.rewards[0].mode, 'changes');
    assert.equal(after.rewards[0].inserted, 1);
    assert.equal((await one("SELECT transaction_amount AS a FROM transactions WHERE transaction_id = 'FAKE-T9'")).a, '15.00');
    assert.equal(Number((await usage(P)).volume), 15);
    await reconcile();
  });

  test('12b. a full pass after all of the above finds nothing the faster checks missed', async () => {
    const conn = await db.getConnection();
    let result;
    try {
      await conn.beginTransaction();
      result = await applyPayfeRewards(conn, 1, { full: true });
      await conn.commit();
    } finally {
      conn.release();
    }
    assert.equal(result.mode, 'full');
    assert.equal(result.inserted, 0);
    assert.equal(result.updated, 0, 'every transaction was already up to date');
  });

  test('12c. deposits made before a player signed up never count, from PayFe or the CSV', async () => {
    const E = '12025550107'; // signs up 20 Dec 16:00 UTC (11:00 Eastern): CSV days
    const F = '12025550108'; // signs up 21 Dec 16:00 UTC (11:00 Eastern): PayFe days
    for (const [phone, signedUp] of [[E, '2026-12-20 16:00:00'], [F, '2026-12-21 16:00:00']]) {
      await db.query(
        `INSERT INTO applications (phone, profile_id, name, email, status, submitted_at, signed_up_at_utc, game_room_id, id_needed)
         VALUES (?, ?, 'FAKE Late Joiner', ?, 'approved', NOW(), ?, 1, 0)`,
        [phone, `FAKE-${phone}`, `fake${phone}@example.test`, signedUp],
      );
      await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'not-a-real-hash')", [phone]);
    }

    // CSV (20 Dec is before the PayFe start date): one second before sign-up is left out.
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      `+${E},FAKE-E1,Send,2026-12-20 10:59:59 EST,70.00,1000,Completed,BCS,${ROOM}`,
      `+${E},FAKE-E2,Send,2026-12-20 11:00:00 EST,30.00,1000,Completed,BCS,${ROOM}`,
    ].join('\n');
    const upload = await transactionService.importTransactions(csv, actor, 1);
    assert.equal(upload.totals.imported, 1);
    assert.equal(upload.totals.beforeSignup, 1);
    assert.deepEqual(upload.beforeSignup.map((r) => r.transactionId), ['FAKE-E1']);
    assert.equal(Number((await usage(E)).volume), 30);

    // PayFe: the same boundary, in UTC.
    const result = await sync([
      payfeRow({ phoneNumber: `+${F}`, transactionId: 'FAKE-F1', referenceId: 'R-F1', transactionDateTime: '2026-12-21 15:59:59', amountUsd: 60 }),
      payfeRow({ phoneNumber: `+${F}`, transactionId: 'FAKE-F2', referenceId: 'R-F2', transactionDateTime: '2026-12-21 16:00:00', amountUsd: 40 }),
    ]);
    assert.equal(result.ok, true);
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM transactions WHERE transaction_id = 'FAKE-F1'")).n), 0);
    assert.equal(Number((await usage(F)).volume), 40);
    assert.equal(await points(F), 100, 'the counted deposit earns its mission');
    // The earlier deposit is still kept for the PayFe Sync page, just not counted.
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM payfe_transactions WHERE transaction_id = 'FAKE-F1'")).n), 1);

    // If F's sign-up moves later (a rejected player who applied again), the next full pass takes
    // out what is now before it, and the mission it earned.
    await db.query("UPDATE applications SET signed_up_at_utc = '2026-12-21 17:00:00' WHERE phone = ? AND game_room_id = 1", [F]);
    const conn = await db.getConnection();
    let full;
    try {
      await conn.beginTransaction();
      full = await applyPayfeRewards(conn, 1, { full: true });
      await conn.commit();
    } finally {
      conn.release();
    }
    assert.equal(full.removedBeforeSignup, 1);
    assert.equal(Number((await usage(F)).volume), 0);
    assert.equal(await points(F), 0);
    const notice = await one("SELECT message FROM notifications WHERE recipient_id = ? AND title = 'Mission reward removed'", [F]);
    assert.match(notice.message, /before you joined this game room/);
    await reconcile();
  });

  test('12d. number changed, account deleted, signed up again with the old number: the deposits are theirs', async () => {
    const [OLD, NEW, STAYS] = ['12025550171', '12025550172', '12025550173'];
    const day = '2026-12-22';
    const join = (phone, at) => db.query(
      `INSERT INTO applications (phone, profile_id, name, email, status, submitted_at, signed_up_at_utc, game_room_id, id_needed)
       VALUES (?, ?, 'FAKE Back', ?, 'approved', NOW(), ?, 1, 1)`, [phone, `FAKE-${phone}`, `fake${phone}@example.test`, at]);
    await db.query('DELETE FROM player_phone_changes WHERE old_phone IN (?)', [[OLD, STAYS]]);
    await db.query("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc, decided_at_utc) VALUES (?, ?, 1, 'approved', '2026-12-22 08:00:00', '2026-12-22 08:00:00')", [OLD, NEW]);
    await join(OLD, `${day} 09:00:00`);
    await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'not-a-real-hash') ON DUPLICATE KEY UPDATE phone = phone", [OLD]);
    const row = (id, time, amountUsd) => payfeRow({ phoneNumber: `+${OLD}`, transactionId: id, referenceId: `R-${id}`, transactionDateTime: `${day} ${time}`, amountUsd });
    const first = row('FAKE-BACK1', '10:00:00', 50);
    const check = await sync([first]);
    assert.equal(check.ok, true);
    const where = async (id) => (await one('SELECT phone FROM payfe_transactions WHERE transaction_id = ?', [id]))?.phone;
    assert.deepEqual([await where('FAKE-BACK1'), await cashback(OLD)], [OLD, 50]);

    // One that an earlier check had given to the number that is gone comes back, once.
    await db.query('DELETE FROM transactions WHERE transaction_id = ?', ['FAKE-BACK1']);
    await db.query('DELETE FROM cashback_deposits WHERE phone = ?', [OLD]);
    await db.query('UPDATE payfe_transactions SET phone = ?, rewards_pending = 0 WHERE transaction_id = ?', [NEW, 'FAKE-BACK1']);
    await sync([first, row('FAKE-BACK2', '11:00:00', 20)]);
    await sync([first, row('FAKE-BACK2', '11:00:00', 20)]);
    assert.deepEqual([await where('FAKE-BACK1'), Number((await usage(OLD)).volume), await cashback(OLD)], [OLD, 70, 70]);

    // The other number signs up as well, or was only left and never deleted: still theirs.
    await join(NEW, `${day} 11:30:00`);
    await db.query('UPDATE applications SET left_at = UTC_TIMESTAMP() WHERE phone = ?', [NEW]);
    await sync([row('FAKE-BACK3', '11:45:00', 5)]);
    assert.deepEqual([await where('FAKE-BACK3'), Number((await usage(OLD)).volume)], [OLD, 75]);

    // Somebody whose new number is still here keeps getting what comes under the old one.
    await db.query("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc, decided_at_utc) VALUES (?, ?, 1, 'approved', '2026-12-22 08:00:00', '2026-12-22 08:00:00')", [STAYS, B]);
    const theirs = payfeRow({ phoneNumber: `+${STAYS}`, transactionId: 'FAKE-STAYS', referenceId: 'R-FAKE-STAYS', transactionDateTime: `${day} 10:30:00`, amountUsd: 5 });
    await sync([theirs]);
    await sync([theirs]);
    assert.equal(await where('FAKE-STAYS'), B);
    await reconcile();
    await db.query('DELETE FROM player_phone_changes WHERE old_phone IN (?)', [[OLD, STAYS]]);
  });

  test('12e. deleted by the master with the real button, then signed up again: new deposits count, old ones never', async (t) => {
    const [SAME, OLD, NEW] = ['12025550181', '12025550182', '12025550183'];
    const day = '2026-12-22';
    const join = async (phone, at) => {
      await db.query(
        `INSERT INTO applications (phone, profile_id, name, email, status, submitted_at, signed_up_at_utc, game_room_id, id_needed)
         VALUES (?, ?, 'FAKE Again', ?, 'approved', NOW(), ?, 1, 1)`, [phone, `FAKE-${phone}`, `fake${phone}@example.test`, at]);
      await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'not-a-real-hash')", [phone]);
    };
    const row = (phone, id, time, amountUsd) => payfeRow({ phoneNumber: `+${phone}`, transactionId: id, referenceId: `R-${id}`, transactionDateTime: `${day} ${time}`, amountUsd });
    await db.query("DELETE FROM supervisors WHERE username = 'fake-owner'");
    const [created] = await db.query("INSERT INTO supervisors (full_name, username, email, password_hash, is_platform_owner, is_active, game_room_id) VALUES ('FAKE Owner', 'fake-owner', 'owner@example.test', 'not-a-real-hash', 1, 1, 1)");
    const token = signSupervisorToken({ id: created.insertId, username: 'fake-owner', game_room_id: 1 });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => { server.once('listening', resolve); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    const path = `http://127.0.0.1:${server.address().port}/api/supervisor/players`;
    const remove = async (phone) => assert.equal((await fetch(`${path}/${phone}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).status, 200);

    // The same number, deleted and back; and a changed number, deleted, back with the old one.
    await join(SAME, `${day} 08:00:00`);
    await join(NEW, `${day} 08:00:00`);
    await db.query("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc, decided_at_utc) VALUES (?, ?, 1, 'approved', '2026-12-22 08:30:00', '2026-12-22 08:30:00')", [OLD, NEW]);
    const before = [row(SAME, 'FAKE-DEL1', '09:00:00', 30), row(OLD, 'FAKE-DEL2', '09:00:00', 30)];
    await sync(before);
    assert.deepEqual([Number((await usage(SAME)).volume), Number((await usage(NEW)).volume)], [30, 30]);
    await remove(SAME);
    await remove(NEW);
    await join(SAME, `${day} 10:00:00`);
    await join(OLD, `${day} 10:00:00`);
    const all = [...before, row(SAME, 'FAKE-DEL3', '10:30:00', 40), row(OLD, 'FAKE-DEL4', '10:30:00', 40)];
    await sync(all);
    await sync(all);
    assert.deepEqual([Number((await usage(SAME)).volume), Number((await usage(OLD)).volume)], [40, 40]);
    assert.deepEqual([await cashback(SAME), await cashback(OLD)], [40, 40]);
    await reconcile();
    await db.query('DELETE FROM player_phone_changes WHERE old_phone = ?', [OLD]);
    await db.query("DELETE FROM supervisors WHERE username = 'fake-owner'");
  });

  test('12f. from the change on, $100 sent counts as $100: for the total and the cashback; earlier deposits stay after fees', async () => {
    const [E1, E2] = ['12025550184', '12025550185'];
    for (const phone of [E1, E2]) {
      await db.query(
        `INSERT INTO applications (phone, profile_id, name, email, status, submitted_at, signed_up_at_utc, game_room_id)
         VALUES (?, ?, 'FAKE Fees', ?, 'approved', NOW(), '2026-12-22 08:00:00', 1)`, [phone, `FAKE-${phone}`, `fake${phone}@example.test`]);
      await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'not-a-real-hash')", [phone]);
    }
    const [[{ was }]] = await db.query("SELECT DATE_FORMAT(before_fees_from, '%Y-%m-%d %H:%i:%s') AS was FROM game_room_payfe_rewards WHERE game_room_id = 1");
    await db.query("UPDATE game_room_payfe_rewards SET before_fees_from = '2026-12-22 10:00:00' WHERE game_room_id = 1");
    const row = (phone, id, time) => payfeRow({ phoneNumber: `+${phone}`, transactionId: id, referenceId: `R-${id}`, transactionDateTime: `2026-12-22 ${time}`, amountUsd: 100 });
    const rows = [
      row(E1, 'FAKE-FEE1', '09:59:59'), fee('FAKE-FEE1', E1, 0.07, 'R-FEE1-F'),
      row(E2, 'FAKE-FEE2', '10:00:00'), fee('FAKE-FEE2', E2, 0.07, 'R-FEE2-F'),
    ];
    const check = async () => {
      assert.deepEqual([Number((await usage(E1)).volume), Number((await usage(E2)).volume)], [99.93, 100]);
      assert.equal(await cashback(E2), 100);
      assert.equal((await one("SELECT fee_usd AS f FROM payfe_transactions WHERE reference_id = 'R-FAKE-FEE2'")).f, '0.07', 'the fee is still on record');
    };
    await sync(rows);
    await check();
    // The daily look at everything changes neither of them.
    await db.query('UPDATE game_room_payfe_rewards SET full_pass_at = NULL');
    await sync(rows);
    await check();
    await reconcile();
    await db.query('UPDATE game_room_payfe_rewards SET before_fees_from = ? WHERE game_room_id = 1', [was]);
  });

  test('12. after three days with no successful check, the missed days are fetched in pieces with no gap', async () => {
    await db.query('DELETE FROM payfe_sync_runs');
    await db.query(`INSERT INTO payfe_sync_runs (run_kind, window_start_utc, window_end_utc, started_at, finished_at, ok)
      VALUES ('recheck', '2026-12-18 11:00:00', '2026-12-19 12:00:00', UTC_TIMESTAMP(), UTC_TIMESTAMP(), 1)`);
    clock = new Date('2026-12-22T12:00:00Z');
    const asked = [];
    const recorder = async (url, init) => { asked.push(JSON.parse(init.body)); return reply([])(); };
    for (let i = 0; i < 6; i += 1) assert.equal((await runPayfeSync({ env: ENV, now: clock, fetch: recorder })).ok, true);
    assert.equal(asked[0].startDateTime, '2026-12-19 11:50:00');
    for (let i = 1; i < asked.length; i += 1) assert.ok(asked[i].startDateTime <= asked[i - 1].endDateTime, `piece ${i} has no gap`);
    assert.ok(asked.some((window) => window.endDateTime === '2026-12-22 12:00:00'), 'caught up to now');
  });
}

// End to end on a real, empty database: only runs with CASHBACK_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CASHBACK_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('monthly tiers and cashback, from deposits to payment and refund', { skip: !ready && 'needs CASHBACK_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'cashback-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { refreshPlayerRewards } = require('./transactionService');
  const { startTierMonth, monthKey, addMonths } = require('./tierMonth');
  const { closeRoomMonths } = require('./cashback');
  const { earnedTierSql } = require('./tierWelcome');
  const { getPointsSummary } = require('./gameCredit');

  const ANN = '12125550131';
  const BEN = '12125550132';
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  await resetSignupState();
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-cashback', 'it-cashback@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-cashback'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-cashback', name: 'IT Super', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  await db.query('DELETE FROM cashback_closed_months');
  await db.query('DELETE FROM cashback_settings');
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL, ended_at = NULL');
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'cashback:%' OR event_key LIKE 'tier-month:%'");
  for (const [tier, minimum] of [['Bronze', 300], ['Silver', 2000], ['Gold', 9000], ['Diamond', 15000]]) {
    await db.query('UPDATE tier_thresholds SET minimum_volume = ? WHERE game_room_id = 1 AND tier_name = ?', [minimum, tier]);
  }

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/cashback${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  for (const [phone, name] of [[ANN, 'Ann Test'], [BEN, 'Ben Test']]) {
    const created = await createSignupSession({ roomCode: room.room_code, name, phone, email: `c${phone}@example.test`, password: 'TestOnly123', playerMobileId: `M-${phone.slice(-9)}` });
    assert.equal(created.success, true, JSON.stringify(created));
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const refresh = async (phone) => {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await refreshPlayerRewards(conn, phone, 1);
      await conn.commit();
    } finally { conn.release(); }
  };
  let nextId = 0;
  const deposit = async (phone, amount, month, day = '01') => {
    nextId += 1;
    await db.query(
      `INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id)
       VALUES (?, ?, 'send', ?, ?, 'Completed', '6326749', 1)`,
      [`it-cash-${nextId}`, phone, `${month}-${day} 00:00:00`, amount],
    );
    await refresh(phone);
    return `it-cash-${nextId}`;
  };
  const refund = async (id, phone) => {
    await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE transaction_id = ?", [id]);
    await refresh(phone);
  };
  const usage = (phone) => one(`SELECT month_volume, month_key, reward_tier, tier_override, ${earnedTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = 1`, [phone]);

  const now = monthKey();
  const last = addMonths(now, -1);
  const next = addMonths(now, 1);
  const inMonth = (month) => new Date(`${month}-02T12:00:00Z`);

  // ----- Tiers come from this month only -----
  await deposit(ANN, 20000, last);
  assert.equal((await usage(ANN)).reward_tier, 'Bronze', 'last month does not count');
  await deposit(ANN, 9500, now);
  assert.deepEqual([(await usage(ANN)).reward_tier, Number((await usage(ANN)).month_volume)], ['Gold', 9500]);
  // Held down by hand to Silver.
  await db.query("UPDATE customer_usage SET tier_override = 'Silver' WHERE phone = ?", [ANN]);
  assert.equal((await usage(ANN)).shown, 'Silver');

  // ----- The 1st of next month -----
  assert.ok(await startTierMonth({ now: inMonth(next) }) >= 1);
  assert.equal(await startTierMonth({ now: inMonth(next) }), 0, 'once');
  const fresh = await usage(ANN);
  assert.deepEqual([fresh.reward_tier, Number(fresh.month_volume), fresh.month_key, fresh.shown, fresh.tier_override], ['Bronze', 0, next, 'Bronze', 'Silver']);
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE event_key = ?", [`tier-month:${next}:${ANN}`])).n), 1);
  // Back to the real month for the rest.
  await startTierMonth();
  assert.equal((await usage(ANN)).reward_tier, 'Gold');
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);

  // ----- Settings -----
  const player = signCustomerToken(ANN, 1);
  assert.equal((await call('GET', '/me', player)).body.enabled, false);
  assert.equal((await call('GET', '/manage', player)).status, 403);
  assert.equal((await call('PUT', '/settings', player, {})).status, 403);
  const rates = { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 };
  const today = (await call('GET', '/manage', staff)).body.today;
  const settings = { enabled: true, rates, monthlyLimit: null, startDate: today };
  assert.equal((await call('PUT', '/settings', staff, { ...settings, startDate: `${last}-01` })).status, 400);
  assert.equal((await call('PUT', '/settings', staff, settings)).status, 200);
  // Pretend it started on the 1st of last month.
  await db.query('UPDATE cashback_settings SET start_date = ? WHERE game_room_id = 1', [`${last}-01`]);

  // ----- The player's page -----
  const mine = (await call('GET', '/me', player)).body;
  assert.deepEqual([mine.current.amount, mine.current.tier, mine.current.rateNow, mine.current.counting], [175, 'Gold', 3, true]);
  assert.deepEqual(mine.months, []);
  assert.equal((await call('PUT', '/me/game', player, { game: 'Chess', username: 'ann' })).status, 400);
  assert.equal((await call('PUT', '/me/game', player, { game: 'Golden Dragon', username: ' ann  77 ' })).body.game.username, 'ann 77');

  // ----- The month ends -----
  const benOld = await deposit(BEN, 500, last);
  assert.deepEqual((await closeRoomMonths(1)).map((row) => [row.month, row.players, row.amount]), [[last, 2, 595]]);
  assert.deepEqual(await closeRoomMonths(1), [], 'only once');
  // New rates do not change a finished month.
  await call('PUT', '/settings', staff, { ...settings, rates: { ...rates, Bronze: 10 } });
  let list = (await call('GET', `/manage?month=${last}`, staff)).body;
  assert.deepEqual(list.players.map((row) => [row.name, row.tier, row.due]), [['Ann Test', 'Diamond', 590], ['Ben Test', 'Bronze', 5]]);
  assert.deepEqual(list.totals, { amount: 595, due: 595, paid: 0 });
  await call('PUT', '/settings', staff, settings);
  assert.equal(list.settings.startDate, `${last}-01`, 'the start date stays once running');

  // ----- Paying -----
  const pay = (phone, month, amount) => call('POST', '/payments', staff, { phone, month, amount });
  assert.equal((await call('POST', '/payments', player, { phone: ANN, month: last, amount: 590 })).status, 403);
  assert.equal((await pay(ANN, last, 580)).body.code, 'AMOUNT_CHANGED');
  assert.equal((await pay(ANN, now, 175)).status, 404, 'not before the month ends');
  const twice = await Promise.all([pay(ANN, last, 590), pay(ANN, last, 590)]);
  assert.deepEqual(twice.map((row) => row.status).sort(), [200, 409], 'two staff at once pay once');
  const paid = (await call('GET', '/me', player)).body.months[0];
  assert.deepEqual([paid.paid, paid.due, paid.game], [590, 0, 'Golden Dragon']);
  assert.equal(Number((await getPointsSummary(ANN, 1)).available), 0, 'cashback gives no points');

  // Undo, then pay again.
  list = (await call('GET', `/manage?month=${last}`, staff)).body;
  const paymentId = list.players.find((row) => row.phone === ANN).payments[0].id;
  assert.equal((await call('POST', `/payments/${paymentId}/undo`, staff)).status, 200);
  assert.equal((await call('POST', `/payments/${paymentId}/undo`, staff)).status, 404);
  assert.equal((await pay(ANN, last, 590)).status, 200);

  // ----- Refunds and late deposits -----
  await refund(benOld, BEN);
  list = (await call('GET', `/manage?month=${last}`, staff)).body;
  assert.equal(list.players.some((row) => row.phone === BEN), false, 'refunded before payment: nothing to pay');
  await deposit(ANN, 100, last, '20');
  list = (await call('GET', '/manage', staff)).body;
  assert.equal(list.selected.month, last, 'opens on the month still to pay');
  assert.equal(list.players[0].due, 5, 'only the difference');
  // Everything from last month refunded after it was paid: it comes off this month's.
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE phone = ? AND transaction_datetime < ?", [ANN, `${now}-01`]);
  await refresh(ANN);
  assert.equal((await call('GET', '/me', player)).body.takenBack, 590);
  await closeRoomMonths(1, { now: inMonth(next) });
  const covered = (await call('GET', '/me', player)).body;
  assert.deepEqual([covered.months[0].amount, covered.months[0].due, covered.takenBack], [175, 0, 415]);

  // ----- Welcome Month earns nothing -----
  await db.query("UPDATE tier_welcome_month SET enabled = 1, started_at = UTC_TIMESTAMP() - INTERVAL 40 DAY, ends_on = CURDATE() + INTERVAL 20 DAY, ends_at = UTC_TIMESTAMP() + INTERVAL 20 DAY, ended_at = NULL WHERE game_room_id = 1");
  const during = (await call('GET', '/me', player)).body.current;
  assert.deepEqual([during.amount, during.counting, during.deposits], [0, false, 9500]);
  assert.ok(during.startsOn > today);

  // ----- Deposits during Welcome Month decide the tier after it -----
  // It ran all of last month and ended with it, so its tier is kept this month.
  const { easternMidnightUtc, runWelcomeMonthJobs, customerWelcomeStatus } = require('./tierWelcome');
  const { recountRoomTiers } = require('./tierMonth');
  const { addDays } = require('./easternTime');
  const utc = (date) => easternMidnightUtc(date).toISOString().slice(0, 19).replace('T', ' ');
  const lastDay = addDays(`${now}-01`, -1);
  await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
  await db.query('UPDATE tier_welcome_month SET enabled = 1, started_at = ?, ends_on = ?, ends_at = ?, ended_at = NULL WHERE game_room_id = 1', [utc(`${last}-01`), lastDay, utc(`${now}-01`)]);
  await deposit(ANN, 6000, last, '03');
  await deposit(ANN, 4000, last, '20');
  await deposit(BEN, 9000, addMonths(last, -1), '28'); // before it began
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
  await db.query('UPDATE customer_usage SET month_key = ? WHERE phone = ?', [last, ANN]);
  await runWelcomeMonthJobs();
  const kept = await usage(ANN);
  assert.deepEqual([kept.shown, Number(kept.month_volume), kept.month_key], ['Gold', 0, now], 'last month decided the tier');
  assert.equal((await usage(BEN)).shown, 'Bronze', 'earlier deposits do not count');
  const told = await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-%'", [ANN]);
  assert.equal(told[0].length, 1);
  assert.match(told[0][0].message, /^You are now Gold, the tier your deposits earned\. You keep it until /);
  const keptUntil = addDays(`${next}-01`, -1);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false, tierUntil: keptUntil });
  const cashbackNow = (await call('GET', '/me', player)).body.current;
  assert.deepEqual([cashbackNow.amount, cashbackNow.tier, cashbackNow.keptTier], [0, 'Bronze', 'Gold'], 'cashback starts from the first step');

  // New deposits do not add to it, but can overtake it. A refund of a Welcome Month deposit lowers it.
  await deposit(ANN, 8000, now);
  assert.equal((await usage(ANN)).shown, 'Gold');
  const big = await deposit(ANN, 7000, now);
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(big, ANN);
  const extra = await deposit(ANN, 6000, last, '25');
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(extra, ANN);
  assert.equal((await usage(ANN)).shown, 'Gold');

  // The month after that, the monthly reset is back.
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-month:%'");
  await startTierMonth({ now: inMonth(next) });
  assert.equal((await usage(ANN)).shown, 'Bronze');
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM notifications WHERE event_key = ?', [`tier-month:${next}:${ANN}`])).n), 1);
  await startTierMonth();
  assert.equal((await usage(ANN)).shown, 'Gold');

  // A new Welcome Month starts counting from zero.
  await db.query("UPDATE tier_welcome_month SET enabled = 1, started_at = UTC_TIMESTAMP(), ends_on = CURDATE() + INTERVAL 30 DAY, ends_at = UTC_TIMESTAMP() + INTERVAL 30 DAY, ended_at = NULL WHERE game_room_id = 1");
  await recountRoomTiers(db, 1);
  assert.equal((await usage(ANN)).shown, 'Silver', 'only the $8,000 of this month');
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');
});
// End to end on a real, empty database: only runs with CASHBACK_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CASHBACK_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('30-day tiers and monthly cashback, from deposits to payment and refund', { skip: !ready && 'needs CASHBACK_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'cashback-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { refreshPlayerRewards } = require('./transactionService');
  const { startTierDay, recountRoomTiers, monthKey, addMonths } = require('./tierPeriod');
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
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'cashback:%' OR event_key LIKE 'tier-%'");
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
  // `at` is a month (with a day) or a whole date.
  const deposit = async (phone, amount, at, day = '01') => {
    nextId += 1;
    await db.query(
      `INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id)
       VALUES (?, ?, 'send', ?, ?, 'Completed', '6326749', 1)`,
      [`it-cash-${nextId}`, phone, `${at.length === 7 ? `${at}-${day}` : at} 00:00:00`, amount],
    );
    await refresh(phone);
    return `it-cash-${nextId}`;
  };
  const refund = async (id, phone) => {
    await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE transaction_id = ?", [id]);
    await refresh(phone);
  };
  const usage = (phone) => one(`SELECT recent_volume, welcome_volume, tier_day, reward_tier, tier_override, ${earnedTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = 1`, [phone]);

  const now = monthKey();
  const last = addMonths(now, -1);
  const next = addMonths(now, 1);
  const inMonth = (month) => new Date(`${month}-02T12:00:00Z`);

  await deposit(ANN, 20000, last);
  await deposit(ANN, 9500, now);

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

  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');

  // ----- Tiers: a deposit counts for 30 days -----
  const { easternMidnightUtc, runWelcomeMonthJobs, customerWelcomeStatus } = require('./tierWelcome');
  const { easternDateString, addDays } = require('./easternTime');
  const day0 = easternDateString();
  const day = (offset) => addDays(day0, offset);
  const onDay = (offset) => ({ now: new Date(`${day(offset)}T17:00:00Z`) });
  const clear = async () => {
    await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
    await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
    await refresh(ANN);
    await refresh(BEN);
  };
  const toldOn = async (offset) => (await db.query('SELECT message FROM notifications WHERE event_key = ?', [`tier-day:${day(offset)}:${ANN}`]))[0].map((row) => row.message);
  await clear();
  await deposit(ANN, 15000, day(-30));
  assert.equal((await usage(ANN)).reward_tier, 'Bronze', 'day 31: it no longer counts');
  await clear();
  await deposit(ANN, 15000, day(-29));
  assert.equal((await usage(ANN)).reward_tier, 'Diamond', 'day 30: it still counts');
  await deposit(ANN, 2500, day(-5));
  assert.ok(await startTierDay(onDay(1)) >= 1);
  assert.equal(await startTierDay(onDay(1)), 0, 'once a day');
  const dropped = await usage(ANN);
  assert.deepEqual([dropped.reward_tier, Number(dropped.recent_volume), dropped.tier_day], ['Silver', 2500, day(1)]);
  assert.match((await toldOn(1)).join(), /^You are now Silver\. Tiers count your deposits from the last 30 days/);
  // What the player's own screens get.
  await startTierDay();
  const session = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/customer/session`, { headers: { Authorization: `Bearer ${player}` } });
    return (await response.json()).usage;
  };
  const seen = await session();
  assert.deepEqual([seen.reward_tier, Number(seen.recent_volume), seen.tier_lasts_until], ['Diamond', 17500, day0]);
  // A tier set by hand holds the player down, and is not news when the tier under it drops to it.
  await db.query("UPDATE customer_usage SET tier_override = 'Silver' WHERE phone = ?", [ANN]);
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
  assert.equal((await usage(ANN)).shown, 'Silver');
  await startTierDay(onDay(1));
  assert.deepEqual([(await usage(ANN)).shown, (await toldOn(1)).length], ['Silver', 0]);
  await startTierDay(onDay(40));
  assert.deepEqual([(await usage(ANN)).shown, (await toldOn(40)).length], ['Bronze', 1]);
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);
  await startTierDay();

  // ----- Deposits during Welcome Month decide the tier after it -----
  // It ran from 40 to 10 days ago, so its tier is kept until 19 days from now.
  const utc = (date) => easternMidnightUtc(date).toISOString().slice(0, 19).replace('T', ' ');
  await clear();
  await db.query('UPDATE tier_welcome_month SET enabled = 1, started_at = ?, ends_on = ?, ends_at = ?, ended_at = NULL WHERE game_room_id = 1', [utc(day(-40)), day(-10), utc(day(-9))]);
  await deposit(ANN, 6000, day(-38));
  await deposit(ANN, 4000, day(-20));
  await deposit(BEN, 9000, day(-45)); // before it began
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
  await runWelcomeMonthJobs();
  const kept = await usage(ANN);
  assert.deepEqual([kept.shown, Number(kept.recent_volume), Number(kept.welcome_volume)], ['Gold', 4000, 10000], 'Welcome Month decided the tier');
  assert.equal((await usage(BEN)).shown, 'Bronze', 'earlier deposits do not count');
  const told = await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-%'", [ANN]);
  assert.equal(told[0].length, 1);
  assert.match(told[0][0].message, /^You are now Gold, the tier your deposits earned\. You keep it until /);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false, tierUntil: day(19) });
  assert.equal((await session()).tier_lasts_until, day(19));
  const cashbackNow = (await call('GET', '/me', player)).body.current;
  assert.deepEqual([cashbackNow.amount, cashbackNow.ownTier], [0, 'Gold'], 'cashback goes by the month alone');

  // New deposits can overtake it. A refund of a Welcome Month deposit lowers it.
  await deposit(ANN, 8000, day0);
  assert.equal((await usage(ANN)).shown, 'Gold');
  const big = await deposit(ANN, 7000, day0);
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(big, ANN);
  const extra = await deposit(ANN, 6000, day(-37));
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(extra, ANN);
  assert.equal((await usage(ANN)).shown, 'Gold');

  // After that only the last 30 days count.
  await startTierDay(onDay(19));
  assert.equal((await usage(ANN)).shown, 'Gold');
  await startTierDay(onDay(20));
  assert.deepEqual([(await usage(ANN)).shown, (await toldOn(20)).length], ['Silver', 1]);
  await startTierDay(onDay(30));
  assert.equal((await usage(ANN)).shown, 'Bronze');
  await startTierDay();
  assert.equal((await usage(ANN)).shown, 'Gold');

  // A new Welcome Month starts counting from zero.
  await db.query("UPDATE tier_welcome_month SET enabled = 1, started_at = UTC_TIMESTAMP(), ends_on = CURDATE() + INTERVAL 30 DAY, ends_at = UTC_TIMESTAMP() + INTERVAL 30 DAY, ended_at = NULL WHERE game_room_id = 1");
  await recountRoomTiers(db, 1);
  const again = await usage(ANN);
  assert.deepEqual([Number(again.welcome_volume), Number(again.recent_volume)], [0, 12000]);
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');
});

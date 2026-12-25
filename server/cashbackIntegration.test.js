// End to end on a real, empty database: only runs with CASHBACK_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CASHBACK_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('one 30-day period for tiers and cashback, from deposits to payment and refund', { skip: !ready && 'needs CASHBACK_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'cashback-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { refreshPlayerRewards } = require('./transactionService');
  const { startTierDay, recountPlayers } = require('./tierPeriod');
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
  await db.query('DELETE FROM cashback_settings');
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL, ended_at = NULL');
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'cashback:%' OR event_key LIKE 'tier-%'");
  await db.query('DELETE FROM deposit_points');
  await db.query('DELETE FROM deposit_point_settings');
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
  const deposit = async (phone, amount, date) => {
    nextId += 1;
    await db.query(
      `INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id)
       VALUES (?, ?, 'send', ?, ?, 'Completed', '6326749', 1)`,
      [`it-cash-${nextId}`, phone, `${date} 00:00:00`, amount],
    );
    await refresh(phone);
    return `it-cash-${nextId}`;
  };
  const refund = async (id, phone) => {
    await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE transaction_id = ?", [id]);
    await refresh(phone);
  };
  const usage = (phone) => one(`SELECT period_volume, DATE_FORMAT(period_ends, '%Y-%m-%d') AS ends, reward_tier, tier_override, ${earnedTierSql('')} AS shown FROM customer_usage WHERE phone = ? AND game_room_id = 1`, [phone]);

  const { easternDateString, addDays } = require('./easternTime');
  const day0 = easternDateString();
  const day = (offset) => addDays(day0, offset);

  // ----- Settings -----
  const player = signCustomerToken(ANN, 1);
  await deposit(ANN, 14000, day(-3));
  await deposit(BEN, 500, day0);
  assert.equal((await call('GET', '/me', player)).body.enabled, false);
  for (const [method, path] of [['GET', '/manage'], ['GET', '/summary'], ['PUT', '/settings'], ['POST', '/payments']]) {
    assert.equal((await call(method, path, player, method === 'GET' ? undefined : {})).status, 403, path);
  }
  const rates = { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 };
  const settings = { enabled: true, rates, monthlyLimit: null, startDate: day0 };
  assert.equal((await call('PUT', '/settings', staff, { ...settings, startDate: day(-1) })).status, 400);
  assert.equal((await call('PUT', '/settings', staff, settings)).status, 200);
  assert.equal((await call('GET', '/settings', player)).status, 403);
  assert.deepEqual((await call('GET', '/settings', staff)).body, { success: true, enabled: true, rates });
  const manage = async () => (await call('GET', '/manage', staff)).body;
  const waiting = async () => (await call('GET', '/summary', staff)).body.waiting;
  let list = await manage();
  assert.deepEqual(list.players.map((row) => [row.name, row.due]), [['Ben Test', 5]], 'deposits from earlier today count, older ones do not');
  // Pretend it started a while ago.
  await db.query('UPDATE cashback_settings SET start_date = ? WHERE game_room_id = 1', [day(-60)]);
  await refresh(ANN);
  assert.equal((await manage()).players.find((row) => row.phone === ANN).due, 310);

  // ----- Each deposit, at the rate of the player's tier -----
  await deposit(ANN, 2000, day(-1)); // Gold to Diamond
  const mine = (await call('GET', '/me', player)).body;
  assert.deepEqual([mine.current.tier, mine.current.rateNow, mine.current.counting, mine.current.amount, mine.due], ['Diamond', 5, true, 390, 390]);
  assert.deepEqual(mine.deposits.map((row) => [row.deposit, row.cashback, row.due]), [[2000, 80, 80], [14000, 310, 310]]);
  assert.deepEqual(mine.deposits[0].parts, [{ tier: 'Gold', rate: 3, amount: 1000 }, { tier: 'Diamond', rate: 5, amount: 1000 }]);
  assert.equal((await call('PUT', '/me/game', player, { game: 'Chess', username: 'ann' })).status, 400);
  assert.equal((await call('PUT', '/me/game', player, { game: 'Golden Dragon', username: ' ann  77 ' })).body.game.username, 'ann 77');
  // New rates only count for new deposits.
  await call('PUT', '/settings', staff, { ...settings, rates: { ...rates, Diamond: 10 } });
  await deposit(ANN, 100, day0);
  assert.equal((await call('GET', '/me', player)).body.due, 400);
  list = await manage();
  assert.equal(list.settings.startDate, day(-60), 'the start date stays once running');
  await call('PUT', '/settings', staff, settings);

  // ----- Marking as loaded -----
  const pay = (phone, amount, paid = 0) => call('POST', '/payments', staff, { phone, amount, paid });
  assert.equal(await waiting(), 2);
  assert.equal((await pay(ANN, 401)).body.code, 'AMOUNT_CHANGED');
  assert.equal((await pay(ANN, -5)).status, 400);
  assert.equal((await pay(ANN, undefined)).status, 400);
  await deposit(ANN, 200, day0); // arrives while staff are loading the $400 they saw
  const twice = await Promise.all([pay(ANN, 400), pay(ANN, 400)]);
  assert.deepEqual(twice.map((row) => row.status).sort(), [200, 409], 'two staff at once pay once');
  assert.equal((await pay(ANN, 10)).body.code, 'ALREADY_PAID', 'an old page is noticed');
  let after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.due, after.deposits.map((row) => row.due)], [10, [10, 0, 0, 0]], 'the new deposit stays on the list');
  assert.equal(Number((await getPointsSummary(ANN, 1)).available), 0, 'cashback gives no points');
  const [told1] = await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'cashback:%'", [ANN]);
  assert.deepEqual(told1.map((row) => row.message), ['$400.00 cashback was loaded into Golden Dragon.']);
  // Undo, then load again.
  const paymentId = (await manage()).loaded[0].id;
  assert.equal((await call('POST', `/payments/${paymentId}/undo`, staff)).status, 200);
  assert.equal((await call('POST', `/payments/${paymentId}/undo`, staff)).status, 404);
  assert.equal((await call('GET', '/me', player)).body.due, 410);
  assert.equal((await pay(ANN, 410)).status, 200);
  assert.equal(await waiting(), 1);

  // ----- Refunds and late deposits -----
  const extra0 = await deposit(ANN, 1000, day0);
  await refund(extra0, ANN);
  assert.equal((await call('GET', '/me', player)).body.due, 0, 'refunded before loading: nothing to load');
  await db.query("UPDATE transactions SET transaction_status = 'Completed' WHERE transaction_id = ?", [extra0]);
  await refresh(ANN);
  assert.equal((await call('GET', '/me', player)).body.due, 50, 'completed again: it counts again');
  await refund(extra0, ANN);
  // The $14,000 is refunded after loading: the later deposits were not Diamond after all.
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE phone = ? AND transaction_amount = 14000", [ANN]);
  await refresh(ANN);
  after = (await call('GET', '/me', player)).body;
  // 2,000 at 1% = 20, 100 at Silver's 2% = 2, 200 at 2% = 4.
  assert.deepEqual([after.current.tier, after.deposits.map((row) => row.cashback), after.due, after.takenBack], ['Silver', [4, 2, 20], 0, 384]);
  await deposit(ANN, 1000, day0);
  after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.due, after.takenBack], [0, 364], 'it comes off the next cashback');

  // ----- A tier set by hand, and switching off -----
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [ANN]);
  await deposit(ANN, 1000, day0);
  after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.current.tier, after.current.rateNow, after.takenBack], ['Bronze', 1, 354]);
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);
  await call('PUT', '/settings', staff, { ...settings, enabled: false });
  await deposit(BEN, 500, day0);
  list = await manage();
  assert.deepEqual(list.players.map((row) => [row.name, row.due]), [['Ben Test', 5]], 'switched off: what was earned can still be loaded');
  await db.query('UPDATE cashback_settings SET enabled = 1, start_date = ? WHERE game_room_id = 1', [day(-60)]);

  // ----- Welcome Month earns the Diamond rate -----
  await db.query('DELETE FROM cashback_deposits');
  await db.query('UPDATE cashback_payments SET undone_at_utc = UTC_TIMESTAMP()');
  await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
  await db.query("UPDATE tier_welcome_month SET enabled = 1, started_at = UTC_TIMESTAMP() - INTERVAL 40 DAY, ends_on = CURDATE() + INTERVAL 20 DAY, ends_at = UTC_TIMESTAMP() + INTERVAL 20 DAY, ended_at = NULL WHERE game_room_id = 1");
  await deposit(ANN, 9500, day0);
  const during = (await call('GET', '/me', player)).body;
  assert.deepEqual([during.current.amount, during.current.counting, during.due, during.current.tier, during.current.rateNow], [475, true, 475, 'Diamond', 5]);
  assert.ok(during.current.welcomeUntil > day0);
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');
  await refresh(ANN);
  assert.equal((await call('GET', '/me', player)).body.due, 475, 'and it stays theirs afterwards');

  // ----- Tiers: one period of 30 days, then back to zero -----
  const { easternMidnightUtc, runWelcomeMonthJobs, customerWelcomeStatus } = require('./tierWelcome');
  const onDay = (offset) => ({ now: new Date(`${day(offset)}T17:00:00Z`) });
  const clear = async () => {
    await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
    await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
    await refresh(ANN);
    await refresh(BEN);
  };
  const recount = async () => {
    await db.query("UPDATE customer_usage SET tier_day = ''");
    await startTierDay();
  };
  const toldOn = async (offset) => (await db.query('SELECT message FROM notifications WHERE event_key = ?', [`tier-day:${day(offset)}:${ANN}`]))[0].map((row) => row.message);
  await clear();
  await deposit(ANN, 15000, day(-30));
  assert.equal((await usage(ANN)).reward_tier, 'Bronze', 'day 31');
  await clear();
  await deposit(ANN, 9000, day(-29));
  await deposit(ANN, 6000, day(-5));
  await deposit(BEN, 2500, day(-1));
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends], ['Diamond', day0], 'day 30');
  // What the player's own screens get.
  const session = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/customer/session`, { headers: { Authorization: `Bearer ${player}` } });
    return response.json();
  };
  const seen = await session();
  assert.deepEqual([seen.usage.reward_tier, Number(seen.usage.period_volume), seen.usage.period_ends], ['Diamond', 15000, day0]);
  assert.deepEqual(seen.summary.periodDeposits, { amount: 15000, count: 2 });
  assert.equal(await startTierDay(), 0, 'nothing is over yet');
  assert.equal(await startTierDay(onDay(1)), 1);
  assert.equal(await startTierDay(onDay(1)), 0, 'once');
  const over = await usage(ANN);
  assert.deepEqual([over.reward_tier, Number(over.period_volume), over.ends], ['Bronze', 0, null], 'the newer deposit is gone too');
  assert.match((await toldOn(1)).join(), /^You are now Bronze and your deposits start again from \$0\./);
  assert.equal((await usage(BEN)).reward_tier, 'Silver', 'Ben has his own 30 days');
  // Counted again from the stored deposits: the same answer as before.
  await recount();
  assert.equal((await usage(ANN)).reward_tier, 'Diamond');
  // The next deposit after it starts new 30 days.
  await db.query('UPDATE transactions SET transaction_datetime = transaction_datetime - INTERVAL 1 DAY WHERE phone = ?', [ANN]);
  await deposit(ANN, 100, day0);
  assert.deepEqual([(await usage(ANN)).reward_tier, Number((await usage(ANN)).period_volume), (await usage(ANN)).ends], ['Bronze', 100, day(29)]);
  // A tier set by hand holds the player down, and Bronze by hand hears nothing new.
  await clear();
  await deposit(ANN, 15000, day0);
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [ANN]);
  assert.equal((await usage(ANN)).shown, 'Bronze');
  await startTierDay(onDay(30));
  assert.equal((await toldOn(30)).length, 0);
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);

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
  assert.deepEqual([kept.shown, Number(kept.period_volume), kept.ends], ['Gold', 10000, day(19)], 'Welcome Month decided the tier');
  assert.deepEqual([(await usage(BEN)).shown, Number((await usage(BEN)).period_volume)], ['Bronze', 0], 'earlier deposits do not count');
  const told = await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-%'", [ANN]);
  assert.equal(told[0].length, 1);
  assert.match(told[0][0].message, /^You are now Gold, the tier your deposits earned\. You keep it until /);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false });
  assert.equal((await session()).usage.period_ends, day(19));
  // The tier it earned is the cashback rate too.
  const small = await deposit(ANN, 100, day0);
  const cashbackNow = (await call('GET', '/me', player)).body;
  assert.deepEqual([cashbackNow.current.tier, cashbackNow.current.rateNow, cashbackNow.due, cashbackNow.current.endsOn], ['Gold', 3, 503, day(19)], '$500 from Welcome Month and $3 now');
  await refund(small, ANN);

  // New deposits add to it. A refund of a Welcome Month deposit lowers it.
  const big = await deposit(ANN, 5000, day0);
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(big, ANN);
  const extra = await deposit(ANN, 5000, day(-37));
  assert.equal((await usage(ANN)).shown, 'Diamond');
  await refund(extra, ANN);
  assert.equal((await usage(ANN)).shown, 'Gold');
  await startTierDay(onDay(19));
  assert.equal((await usage(ANN)).shown, 'Gold');
  await startTierDay(onDay(20));
  assert.deepEqual([(await usage(ANN)).shown, Number((await usage(ANN)).period_volume), (await toldOn(20)).length], ['Bronze', 0, 1]);

  // ----- Welcome Month from the supervisor's buttons -----
  await clear();
  await deposit(ANN, 15000, day(-1));
  const welcomeApp = (path, method, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { Authorization: `Bearer ${staff}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');
  await db.query('INSERT INTO deposit_point_settings (game_room_id, enabled, bronze, silver, gold, diamond, min_deposit, starts_at) VALUES (1, 1, 100, 200, 300, 500, 100, UTC_TIMESTAMP() + INTERVAL 1 YEAR)');
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { endsOn: day(20) })).status, 200);
  const hello = await one("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:start:%' ORDER BY id DESC LIMIT 1", [ANN]);
  assert.match(hello.message, /\. You get 5% cashback on every deposit and 500 points on every deposit of \$100 or more\. Keep playing/);
  await db.query('UPDATE deposit_point_settings SET enabled = 0 WHERE game_room_id = 1');
  assert.deepEqual([Number((await usage(ANN)).period_volume), (await usage(ANN)).reward_tier], [0, 'Bronze'], 'everyone starts from zero');
  await db.query('UPDATE tier_welcome_month SET started_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE game_room_id = 1');
  await deposit(ANN, 2500, day0);
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends], ['Diamond', day(49)]);
  assert.equal((await welcomeApp('supervisor/tier-welcome', 'PUT', { endsOn: day(10) })).status, 200);
  assert.equal((await usage(ANN)).ends, day(39), 'a new end date moves it');
  assert.equal((await welcomeApp('supervisor/tier-welcome/stop', 'POST')).status, 200);
  assert.equal((await usage(ANN)).ends, day(29), 'ended early: 29 days from today');
  await recountPlayers(db, 1);
  assert.equal((await usage(ANN)).ends, day(29));
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL WHERE game_room_id = 1');

  // ----- A Welcome Month planned for a later day -----
  const { startPlannedMonths } = require('./tierWelcome');
  const plan = () => one("SELECT enabled, DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS starts, DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS ends, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started FROM tier_welcome_month WHERE game_room_id = 1");
  const hellos = async () => Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:start:%'", [ANN])).n);
  await clear();
  const beforePlan = await hellos();
  await deposit(ANN, 2500, day0);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(5), endsOn: day(5) })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(-1), endsOn: day(20) })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(5), endsOn: day(35) })).status, 200);
  await startPlannedMonths();
  await runWelcomeMonthJobs();
  assert.deepEqual({ ...(await plan()) }, { enabled: 0, starts: day(5), ends: day(35), started: null });
  assert.deepEqual([(await usage(ANN)).shown, Number((await usage(ANN)).period_volume), await hellos()], ['Silver', 2500, beforePlan], 'a plan changes nothing yet');
  const shownPlan = await (await fetch(`http://127.0.0.1:${server.address().port}/api/supervisor/tier-welcome`, { headers: { Authorization: `Bearer ${staff}` } })).json();
  assert.deepEqual([shownPlan.settings.active, shownPlan.settings.planned.startsOn, shownPlan.settings.planned.endsOn], [false, day(5), day(35)]);
  // Players and the sign-up page get the countdown; a player whose tier is held by hand does not.
  const countdown = { startsOn: day(5), endsOn: day(35), startsAt: easternMidnightUtc(day(5)).toISOString() };
  const { offers, ...dates } = (await customerWelcomeStatus(ANN, 1)).planned;
  assert.deepEqual(dates, countdown);
  assert.ok(Array.isArray(offers));
  const signUpRoom = async () => (await (await fetch(`http://127.0.0.1:${server.address().port}/api/game-rooms/${room.room_code}`)).json()).gameRoom.welcomePlanned;
  assert.deepEqual(await signUpRoom(), { ...countdown, offers });
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [ANN]);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false });
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);
  // Reminders: 3 days before and the day before, once each, only while something is left to set up.
  const { remindBeforePlannedMonths } = require('./tierWelcome');
  const soon = async (phone) => (await db.query("SELECT title, message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:soon%' ORDER BY id", [phone]))[0].map((row) => `${row.title}: ${row.message}`);
  const remind = (offset) => remindBeforePlannedMonths({ now: new Date(`${day(offset)}T17:00:00Z`) });
  await remind(1);
  assert.deepEqual(await soon(ANN), [], '4 days before: nothing yet');
  await db.query("UPDATE customers SET profile_image_key = 'it-photo' WHERE phone = ?", [BEN]);
  await db.query('INSERT INTO customer_birthdays (customer_phone, game_room_id, date_of_birth, verified_by) VALUES (?, 1, ?, ?)', [BEN, '1990-01-01', 'IT Super']);
  for (const offset of [2, 2, 3]) await remind(offset);
  assert.deepEqual(await soon(ANN), ['3 days until you are Diamond: Get your account ready for Diamond Welcome Month: add your photo and set up your birthday freeplay.']);
  await db.query("UPDATE customers SET profile_image_key = 'it-photo' WHERE phone = ?", [ANN]);
  for (const offset of [4, 4, 5]) await remind(offset);
  assert.equal((await soon(ANN)).length, 2);
  assert.equal((await soon(ANN))[1], 'Diamond starts tomorrow: Get your account ready for Diamond Welcome Month: set up your birthday freeplay.');
  assert.deepEqual(await soon(BEN), [], 'an account that is set up gets no reminder');
  await db.query('UPDATE customers SET profile_image_key = NULL WHERE phone IN (?, ?)', [ANN, BEN]);
  await db.query('DELETE FROM customer_birthdays WHERE customer_phone = ?', [BEN]);
  // The dates can be changed, and the plan cancelled.
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(6), endsOn: day(30) })).status, 200);
  assert.deepEqual([(await plan()).starts, (await plan()).ends], [day(6), day(30)]);
  assert.equal((await welcomeApp('supervisor/tier-welcome/stop', 'POST')).status, 200);
  assert.equal(await signUpRoom(), null);
  await startPlannedMonths({ now: new Date(easternMidnightUtc(day(7))) });
  assert.deepEqual({ ...(await plan()) }, { enabled: 0, starts: null, ends: null, started: null }, 'a cancelled plan never starts');
  // Its day comes: not a second before midnight, once, and counted from midnight.
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(1), endsOn: day(31) })).status, 200);
  const midnight = easternMidnightUtc(day(1)).getTime();
  await startPlannedMonths({ now: new Date(midnight - 1000) });
  assert.equal((await plan()).enabled, 0);
  await Promise.all([startPlannedMonths({ now: new Date(midnight) }), startPlannedMonths({ now: new Date(midnight) })]);
  assert.deepEqual({ ...(await plan()) }, { enabled: 1, starts: null, ends: null, started: utc(day(1)) });
  assert.equal(await hellos(), beforePlan + 1);
  assert.deepEqual([(await customerWelcomeStatus(ANN, 1)).active, (await usage(ANN)).shown, Number((await usage(ANN)).period_volume)], [true, 'Bronze', 0], 'on, and everyone starts from zero');
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { startsOn: day(3), endsOn: day(31) })).status, 409);
  await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL, ended_at = NULL WHERE game_room_id = 1');

  // ----- Supervisors change how long a tier lasts -----
  await db.query('DELETE FROM tier_period_lengths');
  await clear();
  await deposit(ANN, 9000, day(-5));
  assert.equal((await usage(ANN)).ends, day(24));
  const setDays = (days) => welcomeApp('tier-period', 'PUT', { days });
  for (const bad of [6, 366, 30.5, '60', null]) assert.equal((await setDays(bad)).status, 400);
  const asPlayer = await fetch(`http://127.0.0.1:${server.address().port}/api/tier-period`, { method: 'PUT', headers: { Authorization: `Bearer ${player}`, 'Content-Type': 'application/json' }, body: '{"days":60}' });
  assert.ok([401, 403].includes(asPlayer.status), 'players cannot');
  assert.equal((await setDays(60)).status, 200);
  assert.equal((await setDays(60)).status, 200);
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM tier_period_lengths'))[0][0].n, 1, 'saving the same again changes nothing');
  await recount();
  assert.deepEqual([(await usage(ANN)).ends, (await usage(ANN)).reward_tier], [day(24), 'Gold'], 'Ann keeps the days she was shown');
  const own = await session();
  assert.deepEqual([own.periodDays, own.nextPeriodDays], [30, 60]);
  await db.query("UPDATE tier_period_lengths SET starts_at = CONCAT(?, ' 00:00:00')", [day0]);
  await deposit(BEN, 100, day0);
  assert.equal((await usage(BEN)).ends, day(59), 'a new period lasts 60 days');
  await startTierDay(onDay(25));
  assert.match((await toldOn(25)).join(), /Your next deposit starts a new 60 days/);
  await db.query('DELETE FROM tier_period_lengths');

  // ----- Points on big deposits -----
  const app2 = (path, method, token, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (response) => ({ status: response.status, body: await response.json() }));
  await clear();
  const available = async () => (await getPointsSummary(ANN, 1)).available;
  const start = await available();
  const wanted = { enabled: true, points: { Bronze: 100, Silver: 200, Gold: 300, Diamond: 500 }, minDeposit: 100 };
  assert.equal((await app2('deposit-points/settings', 'GET', player)).status, 403);
  assert.equal((await app2('deposit-points/settings', 'PUT', player, wanted)).status, 403);
  assert.equal((await app2('customer/missions', 'GET', player)).body.depositPoints, null);
  await deposit(ANN, 100, day0);
  assert.equal((await app2('deposit-points/settings', 'PUT', staff, wanted)).status, 200);
  await refresh(ANN);
  assert.equal(await available(), start, 'only deposits made after it was switched on');
  await db.query("UPDATE deposit_point_settings SET starts_at = '2020-01-01'");
  await refresh(ANN);
  await deposit(ANN, 50, day0);
  assert.equal(await available(), start + 100, '$100 gives 100, $50 gives none');
  const gold = await deposit(ANN, 9000, day0);
  assert.equal(await available(), start + 200, 'a big one gives the same 100');
  await deposit(ANN, 100, day0);
  assert.equal(await available(), start + 200 + 300, 'now Gold');
  await refund(gold, ANN);
  assert.equal(await available(), start + 200, 'a refund takes its points back, and the Gold tier it gave');
  const view = (await app2('customer/missions', 'GET', player)).body.depositPoints;
  assert.deepEqual([view.tier, view.minDeposit, view.recent], ['Bronze', 100, Array(2).fill({ day: day0, deposit: 100, points: 100 })]);
  assert.deepEqual((await app2('deposit-points/me', 'GET', player)).body.depositPoints, view);
  assert.equal((await app2('deposit-points/me', 'GET', staff)).status, 403);
  const history = (await app2(`supervisor/customers/${ANN}/mission-rewards`, 'GET', staff)).body;
  assert.ok(history.rewards.some((row) => row.description === 'Points on a deposit of $100' && row.points === 100));

  // Another value for a point keeps what players have worth the same.
  const { config: credit } = (await app2('game-credit/config', 'GET', staff)).body;
  const rateTo = (rate) => app2('game-credit/config', 'PUT', staff, { pointsPerDollar: rate, options: credit.options });
  const had = await available();
  assert.equal((await rateTo(credit.pointsPerDollar * 10)).status, 200);
  assert.equal(await available(), had * 10);
  await refresh(ANN);
  assert.equal(await available(), had * 10, 'also when their deposits are counted again');
  assert.equal((await rateTo(credit.pointsPerDollar)).status, 200);
  await refresh(ANN);
  assert.equal(await available(), had);
  await db.query('DELETE FROM deposit_points');
  await db.query('DELETE FROM deposit_point_settings');
});

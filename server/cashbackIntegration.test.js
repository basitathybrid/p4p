// End to end on a real, empty database: only runs with CASHBACK_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CASHBACK_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('one 30-day period for tiers and cashback, from deposits to points and refund', { skip: !ready && 'needs CASHBACK_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'cashback-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { refreshPlayerRewards } = require('./transactionService');
  const { startTierDay, recountPlayers } = require('./tierPeriod');
  const { earnedTierSql, shownTierSql } = require('./tierWelcome');
  const { getPointsSummary } = require('./gameCredit');

  const ANN = '12125550131';
  const BEN = '12125550132';
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  await resetSignupState();
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-cashback', 'it-cashback@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-cashback'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-cashback'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-cashback', name: 'IT Super', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  await db.query('DELETE FROM cashback_settings');
  await db.query("UPDATE tier_welcome_month SET tier = 'Diamond', restarts = 1, enabled = 0, started_at = NULL, ended_at = NULL");
  await db.query('DELETE FROM free_tier_players');
  await db.query('DELETE FROM tier_period_lengths');
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'cashback%' OR event_key LIKE 'tier-%'");
  await db.query('DELETE FROM deposit_points');
  await db.query("UPDATE daily_missions SET status = 'inactive'"); // a new database has them on, and their points would count here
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
  const usage = (phone) => one(`SELECT period_volume, DATE_FORMAT(period_ends, '%Y-%m-%d') AS ends, reward_tier, tier_override, ${earnedTierSql('')} AS shown, ${shownTierSql('')} AS seen FROM customer_usage WHERE phone = ? AND game_room_id = 1`, [phone]);

  const { easternDateString, addDays } = require('./easternTime');
  const day0 = easternDateString();
  const day = (offset) => addDays(day0, offset);

  // ----- Settings -----
  const player = signCustomerToken(ANN, 1);
  await deposit(ANN, 14000, day(-3));
  await deposit(BEN, 500, day0);
  assert.equal((await call('GET', '/me', player)).body.enabled, false);
  for (const [method, path] of [['GET', '/manage'], ['PUT', '/settings'], ['POST', '/payments']]) {
    assert.equal((await call(method, path, player, method === 'GET' ? undefined : {})).status, 403, path);
  }
  const rates = { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 };
  const settings = { enabled: true, rates, monthlyLimit: null, startDate: day0 };
  assert.equal((await call('PUT', '/settings', staff, { ...settings, startDate: day(-1) })).status, 400);
  assert.equal((await call('PUT', '/settings', staff, settings)).status, 200);
  assert.equal((await call('GET', '/settings', player)).status, 403);
  assert.deepEqual((await call('GET', '/settings', staff)).body, { success: true, enabled: true, rates });
  const manage = async () => (await call('GET', '/manage', staff)).body;
  const cashPoints = async (phone) => (await getPointsSummary(phone, 1)).available;
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar) VALUES (1, 100) ON DUPLICATE KEY UPDATE points_per_dollar = 100');
  let list = await manage();
  assert.deepEqual(list.earners.map((row) => [row.name, row.earned]), [['Ben Test', 5]], 'deposits from earlier today count, older ones do not');
  // Pretend it started a while ago.
  await db.query('UPDATE cashback_settings SET start_date = ? WHERE game_room_id = 1', [day(-60)]);
  await refresh(ANN);
  assert.equal((await manage()).earners.find((row) => row.phone === ANN).earned, 310);
  assert.deepEqual([await cashPoints(ANN), await cashPoints(BEN)], [31000, 500], 'it is in their points at once');
  // The player hears about it; supervisors have nothing to do, so they do not.
  const heard = async (phone = ANN) => (await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'cashback:points:%' ORDER BY id", [phone]))[0].map((row) => row.message);
  assert.deepEqual(await heard(), ['You earned $310.00 cashback on your deposit: +31,000 points.']);
  assert.deepEqual(await heard(BEN), [], 'not for those counted when it was switched on');

  // ----- Each deposit, at the rate of the player's tier -----
  await deposit(ANN, 2000, day(-1)); // Gold to Diamond
  const mine = (await call('GET', '/me', player)).body;
  assert.deepEqual([mine.current.tier, mine.current.rateNow, mine.current.counting, mine.current.amount, mine.due], ['Diamond', 5, true, 390, 390]);
  assert.deepEqual(mine.deposits.map((row) => [row.deposit, row.cashback, row.due]), [[2000, 80, 80], [14000, 310, 310]]);
  assert.deepEqual(mine.deposits[0].parts, [{ tier: 'Gold', rate: 3, amount: 1000 }, { tier: 'Diamond', rate: 5, amount: 1000 }]);
  // New rates only count for new deposits.
  await call('PUT', '/settings', staff, { ...settings, rates: { ...rates, Diamond: 10 } });
  await deposit(ANN, 100, day0);
  assert.equal((await call('GET', '/me', player)).body.due, 400);
  list = await manage();
  assert.equal(list.settings.startDate, day(-60), 'the start date stays once running');
  await call('PUT', '/settings', staff, settings);

  assert.equal((await heard()).at(-1), 'You earned $10.00 cashback on your deposit: +1,000 points.');
  await refresh(ANN);
  assert.equal((await heard()).length, 3, 'once for each deposit');

  // ----- What staff loaded by hand before does not become points too -----
  await db.query("INSERT INTO cashback_payments (game_room_id, phone, amount, paid_by, paid_at_utc) VALUES (1, ?, 400, 'IT Super', UTC_TIMESTAMP())", [ANN]);
  assert.equal(await cashPoints(ANN), 0);
  await deposit(ANN, 200, day0);
  let after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.earned, after.due, after.deposits.map((row) => row.due)], [410, 10, [10, 0, 0, 0]]);
  assert.equal(await cashPoints(ANN), 1000);
  assert.equal((await manage()).loaded.length, 1);
  await db.query("UPDATE applications SET player_mobile_id = 'Ann 01', player_id = 778899 WHERE phone = ?", [ANN]);
  const listed = await manage();
  assert.deepEqual([listed.earners.find((row) => row.phone === ANN), listed.loaded[0]].map((row) => [row.mobileId, row.playerId]), [['Ann 01', '778899'], ['Ann 01', '778899']]);
  assert.equal((await call('POST', '/payments', staff, { phone: ANN, amount: 10, paid: 400 })).status, 410, 'an old page cannot pay it twice');
  assert.equal(await cashPoints(ANN), 1000);

  // ----- Refunds and late deposits -----
  const extra0 = await deposit(ANN, 1000, day0);
  assert.equal(await cashPoints(ANN), 6000);
  await refund(extra0, ANN);
  assert.equal(await cashPoints(ANN), 1000, 'refunded: the points go too');
  await db.query("UPDATE transactions SET transaction_status = 'Completed' WHERE transaction_id = ?", [extra0]);
  await refresh(ANN);
  assert.equal(await cashPoints(ANN), 6000, 'completed again: it counts again');
  await refund(extra0, ANN);
  await db.query('UPDATE cashback_payments SET amount = 410 WHERE phone = ?', [ANN]);
  // The $14,000 is refunded after loading: the later deposits were not Diamond after all.
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE phone = ? AND transaction_amount = 14000", [ANN]);
  await refresh(ANN);
  after = (await call('GET', '/me', player)).body;
  // 2,000 at 1% = 20, 100 at Silver's 2% = 2, 200 at 2% = 4.
  assert.deepEqual([after.current.tier, after.deposits.map((row) => row.cashback), after.due, after.takenBack], ['Silver', [4, 2, 20], 0, 384]);
  await deposit(ANN, 1000, day0);
  after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.due, after.takenBack], [0, 364], 'it comes off the next cashback');
  assert.equal(await cashPoints(ANN), 0, 'never below zero');

  // ----- A tier set by hand, and switching off -----
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [ANN]);
  await deposit(ANN, 1000, day0);
  after = (await call('GET', '/me', player)).body;
  assert.deepEqual([after.current.tier, after.current.rateNow, after.takenBack], ['Bronze', 1, 354]);
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);
  await call('PUT', '/settings', staff, { ...settings, enabled: false });
  await deposit(BEN, 500, day0);
  list = await manage();
  assert.deepEqual([list.earners.find((row) => row.phone === BEN).earned, await cashPoints(BEN)], [5, 500], 'switched off: what was earned stays, and nothing new');
  await db.query('UPDATE cashback_settings SET enabled = 1, start_date = ? WHERE game_room_id = 1', [day(-60)]);

  // ----- The free Diamond month earns the Diamond rate, for each player's own 30 days -----
  const { easternMidnightUtc, runWelcomeMonthJobs, customerWelcomeStatus } = require('./tierWelcome');
  const utc = (date) => easternMidnightUtc(date).toISOString().slice(0, 19).replace('T', ' ');
  const welcomeApp = (path, method, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { Authorization: `Bearer ${staff}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const noFree = async () => {
    await db.query('DELETE FROM free_tier_players');
    await db.query('UPDATE tier_welcome_month SET enabled = 0, started_at = NULL, ended_at = NULL, planned_starts_on = NULL WHERE game_room_id = 1');
  };
  // As if a player's free days had run from one day to another.
  const giveFree = async (phone, from, last, { tier = 'Diamond', restarts = 1, days = 30 } = {}) => {
    await db.query(
      `INSERT INTO free_tier_players (game_room_id, phone, program_started_at, tier, restarts, days, from_eastern, to_eastern, ends_on, starts_at, ends_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [phone, utc(day(from)), tier, restarts, days, `${day(from)} 00:00:00`, `${day(last + 1)} 00:00:00`, day(last), utc(day(from)), utc(day(last + 1))],
    );
  };
  const clear = async () => {
    await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
    await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
    await refresh(ANN);
    await refresh(BEN);
  };
  await db.query('DELETE FROM cashback_deposits');
  await db.query('UPDATE cashback_payments SET undone_at_utc = UTC_TIMESTAMP()');
  await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
  await giveFree(ANN, -10, 19);
  await deposit(ANN, 9500, day0);
  const during = (await call('GET', '/me', player)).body;
  assert.deepEqual([during.current.amount, during.current.counting, during.due, during.current.tier, during.current.rateNow, during.current.welcomeUntil], [475, true, 475, 'Diamond', 5, day(19)]);
  await db.query('UPDATE free_tier_players SET ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE');
  await refresh(ANN);
  assert.equal((await call('GET', '/me', player)).body.due, 475, 'and it stays theirs afterwards');
  await noFree();

  // ----- Tiers: 30 days from the day a tier is reached -----
  const onDay = (offset) => ({ now: new Date(`${day(offset)}T17:00:00Z`) });
  const recount = async () => {
    await db.query("UPDATE customer_usage SET tier_day = ''");
    await startTierDay();
  };
  const told = async (offset, phone = ANN) => (await db.query('SELECT message FROM notifications WHERE event_key = ?', [`tier-day:${day(offset)}:${phone}`]))[0].map((row) => row.message).join();
  const session = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/customer/session`, { headers: { Authorization: `Bearer ${player}` } });
    return response.json();
  };
  await clear();
  await deposit(ANN, 15000, day(-30));
  assert.equal((await usage(ANN)).reward_tier, 'Bronze', 'day 31');
  await clear();
  await deposit(ANN, 9000, day(-29));
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends], ['Gold', day0], 'day 30');
  await deposit(ANN, 6000, day(-5));
  await deposit(BEN, 2500, day(-1));
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends], ['Diamond', day(24)], '30 days from the day Diamond was reached');
  // What the player's own screens get.
  const seen = await session();
  assert.deepEqual([seen.usage.reward_tier, Number(seen.usage.period_volume), Number(seen.usage.period_renew), seen.usage.period_ends], ['Diamond', 15000, 0, day(24)]);
  assert.deepEqual(seen.summary.periodDeposits, { amount: 15000, count: 2 });
  assert.equal(await startTierDay(), 0, 'nothing is over yet');
  // Renewed: $15,000 more in these days.
  const again = await deposit(ANN, 15000, day0);
  assert.deepEqual([(await usage(ANN)).ends, Number((await session()).usage.period_renew)], [day(24), 15000], 'it renews when the days are over, not before');
  assert.equal(await startTierDay(onDay(25)), 1);
  assert.equal(await startTierDay(onDay(25)), 0, 'once');
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends, Number((await usage(ANN)).period_volume)], ['Diamond', day(54), 0]);
  assert.match(await told(25), /^Your deposits earned Diamond again: you keep it until /);
  // Less: down to what they earned, and not to Bronze.
  await refund(again, ANN);
  await deposit(ANN, 2500, day0);
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
  await startTierDay(onDay(25));
  assert.deepEqual([(await usage(ANN)).reward_tier, (await usage(ANN)).ends], ['Silver', day(54)]);
  assert.match(await told(25), /^Your deposits in your last days earned Silver: you keep it until /);
  // Nothing at all: Bronze, and everything starts again.
  await startTierDay(onDay(55));
  const over = await usage(ANN);
  assert.deepEqual([over.reward_tier, Number(over.period_volume), over.ends], ['Bronze', 0, null]);
  assert.match(await told(55), /^You are now Bronze and your deposits start again from \$0\./);
  // Counted again from the stored deposits: the same answer as before.
  await recount();
  assert.equal((await usage(ANN)).reward_tier, 'Diamond');
  // A tier set by hand holds the player down, and Bronze by hand hears nothing new.
  await clear();
  await deposit(ANN, 15000, day0);
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [ANN]);
  assert.equal((await usage(ANN)).shown, 'Bronze');
  await startTierDay(onDay(30));
  assert.equal(await told(30), '');
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [ANN]);

  // ----- Damian's example: $0 for 29 days of the free month, then a big deposit on day 30 -----
  await clear();
  await giveFree(ANN, -30, -1);
  await giveFree(BEN, -30, -1);
  await deposit(ANN, 15000, day(-1));
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-%'");
  await recountPlayers(db, 1);
  assert.deepEqual([(await usage(ANN)).seen, (await usage(ANN)).ends, (await usage(BEN)).seen], ['Diamond', day(29), 'Bronze'], 'Diamond for 30 days more');
  await runWelcomeMonthJobs();
  await runWelcomeMonthJobs();
  const byes = async (phone) => (await db.query("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-%'", [phone]))[0].map((row) => row.message);
  assert.equal((await byes(ANN)).length, 1, 'one message, once');
  const label = new Date(`${day(29)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  assert.deepEqual([(await byes(ANN))[0], await byes(BEN)], [`Your deposits earned Diamond, so you stay Diamond until ${label}. Well played!`, ['You are now Bronze. Every deposit moves you up.']]);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false });
  const after30 = await deposit(ANN, 100, day0);
  assert.equal(Number((await one('SELECT amount FROM cashback_deposits WHERE transaction_id = ?', [after30])).amount), 5, 'and 5% on all of it');
  await noFree();

  // ----- From the supervisor's buttons: everyone starts, a new player gets their own days -----
  await clear();
  await deposit(ANN, 15000, day(-1));
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 0 })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 93 })).status, 400);
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [BEN]);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, endsOn: day(31) })).status, 200);
  const hello = await one("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:start:%' ORDER BY id DESC LIMIT 1", [ANN]);
  assert.match(hello.message, /\. You get 5% cashback on every deposit\. Keep playing/);
  assert.deepEqual([Number((await usage(ANN)).period_volume), (await usage(ANN)).reward_tier, (await usage(ANN)).seen, (await usage(ANN)).ends], [0, 'Bronze', 'Diamond', day(29)], 'everyone starts from zero');
  assert.equal((await customerWelcomeStatus(ANN, 1)).tierUntil, day(59));
  assert.notEqual((await usage(BEN)).seen, 'Diamond', 'not approved yet');
  // It began 20 days ago; Ben deposited 3 days ago while waiting, and is approved today.
  await db.query('UPDATE tier_welcome_month SET started_at = ? WHERE game_room_id = 1', [utc(day(-20))]);
  await db.query('UPDATE free_tier_players SET program_started_at = ?, from_eastern = ?, starts_at = ?, ends_on = ?, to_eastern = ?, ends_at = ?', [utc(day(-20)), `${day(-20)} 00:00:00`, utc(day(-20)), day(9), `${day(10)} 00:00:00`, utc(day(10))]);
  await db.query('UPDATE applications SET signed_up_at_utc = ?, player_id = 445566 WHERE phone = ?', [utc(day(-4)), BEN]);
  await deposit(BEN, 9000, day(-3));
  const { decideApplication } = require('./signupService');
  assert.equal((await decideApplication(BEN, 1, 'approved', 'IT Super')).success, true);
  const benFree = await customerWelcomeStatus(BEN, 1);
  assert.deepEqual([benFree.active, benFree.endsOn, benFree.daysLeft >= 29, benFree.earnedTier], [true, day(29), true, 'Gold'], '30 days of their own, and what they deposited while waiting counts');
  assert.match((await one("SELECT message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:own:%'", [BEN])).message, /^You are Diamond for free until .*, your own Diamond Welcome Month\. You get 5% cashback on every deposit\./);
  await recountPlayers(db, 1);
  assert.equal((await customerWelcomeStatus(ANN, 1)).endsOn, day(9), "Ann's days did not move");
  const { giveFreeDays } = require('./tierWelcome');
  assert.equal(await giveFreeDays(db, 1), 0, 'each player gets it once');
  assert.equal((await welcomeApp('supervisor/tier-welcome', 'PUT', { endsOn: day(15) })).status, 200);
  assert.deepEqual([(await customerWelcomeStatus(ANN, 1)).endsOn, (await customerWelcomeStatus(BEN, 1)).endsOn], [day(9), day(29)], 'the last day for new players moves nobody');
  // Closed for new players: those who have days keep them.
  await db.query('UPDATE tier_welcome_month SET ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE game_room_id = 1');
  await runWelcomeMonthJobs();
  assert.deepEqual([Number((await one('SELECT enabled FROM tier_welcome_month WHERE game_room_id = 1')).enabled), (await customerWelcomeStatus(BEN, 1)).active], [0, true]);
  await db.query('UPDATE tier_welcome_month SET enabled = 1, ended_at = NULL, ends_at = UTC_TIMESTAMP() + INTERVAL 5 DAY WHERE game_room_id = 1');
  assert.equal((await welcomeApp('supervisor/tier-welcome/stop', 'POST')).status, 200);
  assert.deepEqual([(await customerWelcomeStatus(BEN, 1)).active, (await usage(BEN)).seen, (await usage(BEN)).ends], [false, 'Gold', day0], 'stopped by hand: the tier they earned');
  await startTierDay(onDay(1));
  assert.deepEqual([(await usage(BEN)).seen, (await usage(BEN)).ends], ['Gold', day(30)], 'for the next 30 days');
  await noFree();

  // ----- A Welcome Month planned for a later day -----
  const { startPlannedMonths } = require('./tierWelcome');
  const plan = () => one("SELECT enabled, DATE_FORMAT(planned_starts_on, '%Y-%m-%d') AS starts, DATE_FORMAT(planned_ends_on, '%Y-%m-%d') AS ends, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started FROM tier_welcome_month WHERE game_room_id = 1");
  const hellos = async () => Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:start:%'", [ANN])).n);
  await clear();
  const beforePlan = await hellos();
  await deposit(ANN, 2500, day0);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, startsOn: day(5), endsOn: day(4) })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { tier: 'Bronze', days: 5, startsOn: day(5) })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, startsOn: day(-1) })).status, 400);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, startsOn: day(5), endsOn: day(35) })).status, 200);
  await startPlannedMonths();
  await runWelcomeMonthJobs();
  assert.deepEqual({ ...(await plan()) }, { enabled: 0, starts: day(5), ends: day(35), started: null });
  assert.deepEqual([(await usage(ANN)).shown, Number((await usage(ANN)).period_volume), await hellos()], ['Silver', 2500, beforePlan], 'a plan changes nothing yet');
  const shownPlan = await (await fetch(`http://127.0.0.1:${server.address().port}/api/supervisor/tier-welcome`, { headers: { Authorization: `Bearer ${staff}` } })).json();
  assert.deepEqual([shownPlan.settings.active, shownPlan.settings.planned.startsOn, shownPlan.settings.planned.endsOn], [false, day(5), day(35)]);
  // Players and the sign-up page get the countdown; a player whose tier is held by hand does not.
  const countdown = { tier: 'Diamond', name: 'Diamond Welcome Month', startsOn: day(5), endsOn: day(34), days: 30, startsAt: easternMidnightUtc(day(5)).toISOString() };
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
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 25, startsOn: day(6) })).status, 200);
  assert.deepEqual([(await plan()).starts, (await plan()).ends], [day(6), day(30)]);
  assert.equal((await welcomeApp('supervisor/tier-welcome/stop', 'POST')).status, 200);
  assert.equal(await signUpRoom(), null);
  await startPlannedMonths({ now: new Date(easternMidnightUtc(day(7))) });
  assert.deepEqual({ ...(await plan()) }, { enabled: 0, starts: null, ends: null, started: null }, 'a cancelled plan never starts');
  // Its day comes: not a second before midnight, once, and counted from midnight.
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, startsOn: day(1), endsOn: day(31) })).status, 200);
  const midnight = easternMidnightUtc(day(1)).getTime();
  await startPlannedMonths({ now: new Date(midnight - 1000) });
  assert.equal((await plan()).enabled, 0);
  await Promise.all([startPlannedMonths({ now: new Date(midnight) }), startPlannedMonths({ now: new Date(midnight) })]);
  assert.deepEqual({ ...(await plan()) }, { enabled: 1, starts: null, ends: null, started: utc(day(1)) });
  assert.equal(await hellos(), beforePlan + 1);
  assert.equal((await customerWelcomeStatus(ANN, 1)).endsOn, day(30), '30 days, although new players can join until day 31');
  assert.deepEqual([(await customerWelcomeStatus(ANN, 1)).active, (await usage(ANN)).shown, Number((await usage(ANN)).period_volume)], [true, 'Bronze', 0], 'on, and everyone starts from zero');
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { days: 30, startsOn: day(3) })).status, 409);
  await noFree();

  // ----- A free Silver or Gold only lifts players -----
  await db.query('DELETE FROM transactions WHERE phone IN (?, ?)', [ANN, BEN]);
  await deposit(ANN, 9500, day(-10));
  await deposit(BEN, 100, day(-1));
  const goldUntil = (await usage(ANN)).ends;
  assert.deepEqual([(await usage(ANN)).seen, goldUntil, (await usage(BEN)).seen], ['Gold', day(19), 'Bronze']);
  const lastHello = async (phone) => (await one("SELECT COALESCE(MAX(id), 0) AS id FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:start:%'", [phone])).id;
  const [annBefore, benBefore] = [await lastHello(ANN), await lastHello(BEN)];
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { tier: 'Silver', startsOn: day0, days: 5 })).status, 200);
  await db.query('UPDATE free_tier_players SET from_eastern = from_eastern - INTERVAL 1 DAY');
  await recountPlayers(db, 1);
  assert.deepEqual([(await usage(ANN)).seen, (await usage(ANN)).ends, Number((await usage(ANN)).period_volume)], ['Gold', goldUntil, 9500], 'nobody goes down or starts again');
  assert.deepEqual([(await usage(BEN)).seen, (await usage(BEN)).reward_tier, Number((await usage(BEN)).period_volume)], ['Silver', 'Bronze', 100]);
  assert.deepEqual([(await lastHello(ANN)) === annBefore, (await lastHello(BEN)) > benBefore], [true, true], 'only players it lifts are told');
  const benNow = await customerWelcomeStatus(BEN, 1);
  assert.deepEqual([benNow.active, benNow.tier, benNow.name, benNow.earnedTier, benNow.tierUntil], [true, 'Silver', 'Silver Days', 'Bronze', null]);
  assert.deepEqual(await customerWelcomeStatus(ANN, 1), { active: false });
  // A deposit earns the Silver rate, and more once their own deposits are above it.
  await db.query("DELETE FROM cashback_deposits WHERE phone IN (?, ?)", [ANN, BEN]);
  await db.query('UPDATE cashback_settings SET monthly_limit = NULL WHERE game_room_id = 1');
  const lifted = await deposit(BEN, 1000, day0);
  const earnedBy = async (id) => Number((await one('SELECT amount FROM cashback_deposits WHERE transaction_id = ?', [id])).amount);
  assert.equal(await earnedBy(lifted), 20, '2% on $1,000');
  const higher = await deposit(ANN, 100, day0);
  assert.equal(await earnedBy(higher), 3, 'Gold keeps its 3%');
  // A tier set by hand still holds a player down.
  await db.query("UPDATE customer_usage SET tier_override = 'Bronze' WHERE phone = ?", [BEN]);
  assert.equal((await usage(BEN)).seen, 'Bronze');
  await db.query('UPDATE customer_usage SET tier_override = NULL WHERE phone = ?', [BEN]);
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { tier: 'Gold', startsOn: day0, days: 5 })).status, 409);
  // It ends by itself: back to what they earned.
  await db.query('UPDATE tier_welcome_month SET ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE game_room_id = 1');
  await db.query('UPDATE free_tier_players SET ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE');
  assert.equal((await usage(BEN)).seen, 'Bronze');
  await runWelcomeMonthJobs();
  const bye = await one("SELECT title, message FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-welcome:end:%' ORDER BY id DESC LIMIT 1", [BEN]);
  assert.deepEqual([bye.title, bye.message], ['Silver Days have ended', 'You are now Bronze, the tier your deposits earned. New deposits can move you up.']);
  await recountPlayers(db, 1);
  assert.deepEqual([(await usage(ANN)).seen, (await usage(ANN)).ends], ['Gold', goldUntil]);
  // One free Diamond day does not start anyone from zero either.
  await noFree();
  assert.equal((await welcomeApp('supervisor/tier-welcome/start', 'POST', { tier: 'Diamond', startsOn: day0, days: 1 })).status, 200);
  assert.deepEqual([(await usage(ANN)).seen, Number((await usage(ANN)).period_volume), (await customerWelcomeStatus(ANN, 1)).name], ['Diamond', 9600, 'Diamond Day']);
  assert.equal((await welcomeApp('supervisor/tier-welcome/stop', 'POST')).status, 200);
  await noFree();
  await clear();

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
  assert.match(await told(25), /Your next deposit starts a new 60 days/);
  await db.query('DELETE FROM tier_period_lengths');

  // ----- The old points on big deposits: kept, but no new ones -----
  const app2 = (path, method, token, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (response) => ({ status: response.status, body: await response.json() }));
  await clear();
  const available = async () => (await getPointsSummary(ANN, 1)).available;
  const start = await available();
  const old = await deposit(ANN, 100, day0);
  const cash = async () => Math.floor((await call('GET', '/me', player)).body.due * 100);
  assert.equal(await available(), start + 100, 'a deposit of $100 gives its 1% cashback and nothing else');
  await db.query("INSERT INTO deposit_points (game_room_id, transaction_id, phone, deposited_at, deposit, points, rules) VALUES (1, ?, ?, ?, 100, 100, '{}')", [old, ANN, `${day0} 12:00:00`]);
  await deposit(ANN, 9000, day0);
  assert.equal(await available(), 100 + await cash(), 'what was earned stays');
  const history = (await app2(`supervisor/customers/${ANN}/mission-rewards`, 'GET', staff)).body;
  assert.ok(history.rewards.some((row) => row.description === 'Points on a deposit of $100' && row.points === 100));
  assert.ok(history.rewards.some((row) => row.description === 'Cashback on a deposit of $100' && row.points === 100));
  assert.equal(history.rewards.reduce((sum, row) => sum + row.points, 0), await available(), 'the history adds up to the balance');
  assert.equal(history.pagination.total, history.rewards.length);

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
  await refund(old, ANN);
  assert.equal(await available(), await cash(), 'a refund takes them back');

  // ----- Claims: only on the claim day, in whole dollars, and the cents stay -----
  await clear();
  await db.query('DELETE FROM deposit_points');
  const { missionDayString } = require('./easternTime');
  const weekday = new Date(`${missionDayString()}T00:00:00Z`).getUTCDay();
  const claimOn = (claimDay) => app2('game-credit/config', 'PUT', staff, { pointsPerDollar: 100, claimDay, options: [{ amount: 5, active: true }, { amount: 10, active: true }] });
  const claim = (amount) => app2('game-credit/me/requests', 'POST', player, { amount, game: 'Golden Dragon', gameUsername: 'ann77' });
  await deposit(ANN, 515.4, day0); // 1% = $5.15
  assert.equal(await available(), 515);
  assert.equal((await claimOn(7)).status, 400);
  assert.equal((await claimOn((weekday + 1) % 7)).body.config.claimDay, (weekday + 1) % 7);
  const early = await claim(5);
  assert.deepEqual([early.status, early.body.code, await available()], [409, 'CLAIMS_CLOSED', 515]);
  assert.match(early.body.message, /5 AM until \w+ 5 AM Eastern time/);
  assert.equal((await app2('game-credit/me', 'GET', player)).body.claim.open, false);
  assert.equal((await session()).summary.claim.open, false);
  await claimOn(weekday);
  // An older page saves without a claim day: it stays.
  assert.equal((await app2('game-credit/config', 'PUT', staff, { pointsPerDollar: 100, options: [{ amount: 5, active: true }] })).body.config.claimDay, weekday);
  assert.equal((await claim(5.15)).status, 400, 'no cents');
  // Never without a Mobile ID, and it is filled in: the player's own, or the login staff sent them.
  const claimAs = (gameUsername) => app2('game-credit/me/requests', 'POST', player, { amount: 5, game: 'Golden Dragon', gameUsername });
  for (const empty of [undefined, '', '  ', '\u200b', 'M-123']) assert.equal((await claimAs(empty)).status, 400);
  const [[ownId]] = await db.query('SELECT player_mobile_id AS id FROM applications WHERE phone = ? AND game_room_id = 1', [ANN]);
  const filledIn = async () => (await app2('game-credit/me', 'GET', player)).body.mobileIds;
  assert.equal((await filledIn())['Golden Dragon'], ownId.id);
  assert.equal(await available(), 515, 'nothing was held');
  assert.equal((await claim(5)).status, 201);
  assert.equal(await available(), 15, '15 cents stay');
  // Staff see that this is not the player's own Mobile ID.
  assert.equal((await app2('game-credit/requests?status=pending', 'GET', staff)).body.requests[0].profileMobileId, ownId.id);
  assert.equal((await claim(5)).body.code, 'NOT_ENOUGH_POINTS');
  await deposit(ANN, 485, day0); // the total reaches $1,000.40: 1% = $4.85
  assert.equal(await available(), 500, 'and add up with the next cashback');
  assert.equal((await claim(5)).status, 201);
  assert.equal(await available(), 0);
  assert.equal((await claimOn(null)).body.config.claimDay, null);
  assert.equal((await app2('game-credit/me', 'GET', player)).body.claim.open, true, 'every day');
  await db.query('DELETE FROM game_credit_requests WHERE customer_phone = ?', [ANN]);
  await db.query('UPDATE game_credit_settings SET claim_day = 1');
  await db.query('DELETE FROM deposit_points');

  // ----- A tier set by hand, up and down, through the staff page's own calls -----
  await noFree();
  await clear();
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'tier-change:%'");
  const setTier = async (tier) => { const answer = await welcomeApp(`review/customers/${BEN}/tier`, 'POST', { tier }); return { status: answer.status, body: await answer.json() }; };
  const revert = async () => (await welcomeApp(`review/customers/${BEN}/tier/revert`, 'POST')).status;
  const byHand = async () => { const [[row]] = await db.query(`SELECT reward_tier AS earned, tier_override AS given, tier_override_up AS up, ${shownTierSql('')} AS seen FROM customer_usage WHERE phone = ? AND game_room_id = 1`, [BEN]); return [row.earned, row.given, row.up, row.seen]; };
  const lastNews = async () => (await one("SELECT title FROM notifications WHERE recipient_id = ? AND event_key LIKE 'tier-change:%' ORDER BY id DESC LIMIT 1", [BEN]))?.title;
  await refresh(BEN);
  assert.deepEqual(await byHand(), ['Bronze', null, 0, 'Bronze']);
  assert.deepEqual([(await setTier('Bronze')).status, (await setTier('Bronze')).body.code], [400, 'SAME_TIER']);
  assert.deepEqual((await setTier('Diamond')).body, { success: true, tier: 'Diamond', shownTier: 'Diamond' });
  assert.deepEqual([await byHand(), await lastNews()], [['Bronze', 'Diamond', 1, 'Diamond'], 'Tier upgraded']);
  const ben = signCustomerToken(BEN, 1);
  const given = await app2('customer/session', 'GET', ben);
  assert.deepEqual([given.body.usage?.reward_tier, given.body.usage?.tier_override, given.body.usage?.tier_override_up], ['Diamond', 'Diamond', 1]);
  assert.deepEqual([(await call('GET', '/me', ben)).body.current.tier, (await call('GET', '/me', ben)).body.current.rateNow], ['Diamond', 5]);
  assert.equal(await earnedBy(await deposit(BEN, 100, day0)), 5, 'the cashback of the tier they were given');
  assert.deepEqual(await byHand(), ['Bronze', 'Diamond', 1, 'Diamond']);
  // The Diamond show: once, and again each time a master gives Diamond by hand, also from Diamond to Diamond.
  const sees = async () => Boolean((await app2('customer/session', 'GET', ben)).body.diamondShow);
  const watch = () => app2('customer/diamond-seen', 'POST', ben);
  assert.equal(await sees(), true);
  await watch();
  assert.equal(await sees(), false);
  assert.deepEqual((await setTier('Bronze')).body, { success: true, tier: 'Bronze', shownTier: 'Bronze' }, 'their own tier is the same as Revert to Normal');
  assert.deepEqual(await byHand(), ['Bronze', null, 0, 'Bronze']);
  assert.equal(await sees(), false);
  await setTier('Diamond');
  assert.equal(await sees(), true, 'up again');
  await watch();
  await setTier('Diamond');
  assert.equal(await sees(), true, 'given once more');
  // Given Silver, their own deposits can still take them higher.
  await setTier('Silver');
  assert.equal((await byHand())[3], 'Silver');
  await deposit(BEN, 9500, day0);
  assert.deepEqual(await byHand(), ['Gold', 'Silver', 1, 'Gold']);
  assert.equal((await app2('customer/session', 'GET', ben)).body.usage.tier_override, null, 'then it is their own tier');
  // Down holds them, and stays down when their deposits are gone.
  await setTier('Silver');
  assert.deepEqual([await byHand(), await lastNews()], [['Gold', 'Silver', 0, 'Silver'], 'Tier changed']);
  assert.equal(await earnedBy(await deposit(BEN, 100, day0)), 2, 'held down to the Silver rate');
  await giveFree(BEN, 0, 29, { restarts: 0 });
  assert.equal((await byHand())[3], 'Silver', 'also during free days');
  assert.equal(await revert(), 200);
  assert.equal((await byHand())[3], 'Diamond');
  // Free days already give more than the tier by hand: nothing changes for them now.
  await setTier('Bronze');
  await revert();
  await noFree();
  assert.deepEqual([await byHand(), await revert()], [['Gold', null, 0, 'Gold'], 404]);
});

// End to end on a real, empty database: only runs with BONUS_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.BONUS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The $25 rules, in everything that gives something free', { skip: !ready && 'needs BONUS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'bonus-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { getPointsSummary } = require('./gameCredit');
  const { recordCustomerLogin } = require('./missionService');
  const { processPromos } = require('./promos');
  const { bonusStatus } = require('./bonusRules');
  const { easternDateString, toEasternWallTime } = require('./easternTime');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  const clean = async () => {
    for (const table of ['bonus_unlocks', 'payfe_past_deposits', 'payfe_past_progress', 'daily_spins', 'promo_awards', 'promo_settings', 'promo_runs', 'feed_comment_awards', 'feed_comment_rewards', 'feed_comments', 'feed_posts', 'customer_points_ledger', 'customer_login_days', 'birthday_freeplay_grants', 'customer_birthdays', 'game_credit_requests', 'referrals', 'payfe_transactions', 'transactions', 'customer_usage', 'tier_welcome_month', 'daily_missions', 'notifications']) await db.query(`DELETE FROM ${table}`);
    await resetSignupState();
  };
  await clean();
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar, claim_day) VALUES (1, 100, NULL) ON DUPLICATE KEY UPDATE points_per_dollar = 100, claim_day = NULL');
  await db.query('INSERT INTO game_credit_options (game_room_id, amount_dollars, is_active) VALUES (1, 5, 1) ON DUPLICATE KEY UPDATE is_active = 1');
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-bonus', 'it-bonus@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-bonus'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-bonus'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-bonus', name: 'IT Super', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const [ANN, BEN, CAT] = ['12125550601', '12125550602', '12125550603'];
  for (const [phone, name] of [[ANN, 'Ann'], [BEN, 'Ben'], [CAT, 'Cat']]) {
    if (!(await one('SELECT phone FROM applications WHERE phone = ?', [phone]))) {
      const created = await createSignupSession({ roomCode: room.room_code, name, phone, email: `b${phone}@example.test`, password: 'TestOnly123', playerMobileId: `B-${phone.slice(-9)}` });
      assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    }
    await db.query("UPDATE applications SET status = 'approved', id_needed = 0 WHERE phone = ?", [phone]);
  }
  const [ann, ben, cat] = [ANN, BEN, CAT].map((phone) => signCustomerToken(phone, 1));
  let next = 0;
  // PayFe's own record: also what was sent before the sign-up, which `transactions` never has.
  const payfe = async (phone, amount, { status = 'completed', kind = 'payment', refundOf = null, daysAgo = 40 } = {}) => {
    const id = `it-bonus-${next += 1}`;
    const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
    await db.query(
      `INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, refund_of_reference_id, transaction_status, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd, net_amount_usd)
       VALUES (?, ?, 1, ?, 'send', ?, ?, ?, '6326749', ?, ?, ?, ?)`,
      [id, id, phone, kind, refundOf, status, at.slice(0, 19).replace('T', ' '), toEasternWallTime(at), amount, amount * 0.95],
    );
    return id;
  };
  const status = (phone) => bonusStatus(db, phone, 1);
  const tier = (phone, value) => db.query('INSERT INTO customer_usage (phone, game_room_id, reward_tier) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE reward_tier = VALUES(reward_tier)', [phone, value]);

  // ---------- What counts as loaded ----------
  assert.deepEqual([(await status(ANN)).loaded, (await status(ANN)).unlocked, (await status(ANN)).tier], [0, false, 'Bronze']);
  await payfe(ANN, 10);
  await payfe(ANN, 50, { status: 'failed' });
  assert.equal((await status(ANN)).loaded, 10);
  const [first] = await Promise.all([payfe(ANN, 15)]);
  assert.equal((await status(ANN)).unlocked, true); // $10 + $15, before fees
  await payfe(ANN, 15, { kind: 'refund', refundOf: first });
  assert.deepEqual([(await status(ANN)).loaded, (await status(ANN)).unlocked], [10, false]);
  // The same deposit in both tables counts once; one that only the old upload brought counts too.
  await db.query("INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id, source) VALUES ('it-bonus-1', ?, 'send', NOW(), 9.5, 'Completed', '6326749', 1, 'payfe')", [ANN]);
  assert.equal((await status(ANN)).loaded, 10);
  await db.query("INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id, source) VALUES ('it-bonus-csv', ?, 'send', NOW(), 5, 'Completed', '6326749', 1, 'csv')", [ANN]);
  assert.equal((await status(ANN)).loaded, 15);

  // ---------- Deposits from before the PayFe sync: only for the $25 ----------
  const { fillPastDeposits } = require('./payfePastDeposits');
  const EVE = '12125550605';
  const [now, asked] = [new Date('2026-10-20T00:00:00Z'), []];
  const row = (referenceId, at, amountUsd, more = {}) => ({
    phoneNumber: `+${EVE}`, transactionId: referenceId, referenceId, transactionType: 'Send', isFee: false, transactionDateTime: at, amountUsd,
    amountSats: 1, transactionStatus: 'Completed', transactionSystem: 'BCS', grName: room.room_code, ...more,
  });
  const report = [
    row('it-past-1', '2026-10-02 10:00:00', 20),
    row('it-past-fee', '2026-10-02 10:00:01', 1, { transactionId: 'it-past-1', transactionType: 'Security Fee', isFee: true, transactionSystem: 'PayFe', grName: null }),
    row('it-past-2', '2026-10-03 10:00:00', 40, { transactionStatus: 'Failed' }),
    row('it-past-3', '2026-10-03 11:00:00', 40, { grName: '7654321' }),
    row('it-past-4', '2026-10-04 10:00:00', 40, { transactionType: 'Receive' }),
    row('it-past-5', '2026-10-05 10:00:00', 30),
    row('it-past-5b', '2026-10-12 10:00:00', 30, { transactionId: 'it-past-5', transactionType: 'Refund', grName: null }), // a week later
    row('it-past-6', '2026-10-15 00:00:00', 4), // on the edge of two weeks: in both answers
    row('it-past-7', '2026-10-18 10:00:00', 7), // also in the sync's own record
  ];
  const answer = (rows) => ({ ok: true, status: 200, text: async () => JSON.stringify({ isSucceed: true, status: 'Success', statusCode: 200, apiData: { count: rows.length, transactions: rows } }) });
  let down = false;
  const payfeFetch = async (url, { body }) => {
    const { startDateTime, endDateTime } = JSON.parse(body);
    asked.push(startDateTime.slice(0, 10));
    if (down) return { ok: false, status: 503, text: async () => '' };
    return answer(report.filter((item) => item.transactionDateTime >= startDateTime && item.transactionDateTime <= endDateTime));
  };
  const fill = (options) => fillPastDeposits({ env: { PAYFE_API_KEY: 'fake', PAYFE_REPORT_SIGNING_SECRET: 'fake' }, now, fetch: payfeFetch, ...options });
  assert.deepEqual(await fill({ budgetMs: 0 }), { ok: true, weeks: 1, finished: false });
  assert.equal((await status(EVE)).loaded, 50);
  down = true;
  assert.equal((await fill()).ok, false);
  down = false;
  assert.deepEqual(await fill(), { ok: true, weeks: 2, finished: true }); // goes on where it stopped
  assert.deepEqual(asked, ['2026-10-01', '2026-10-08', '2026-10-08', '2026-10-15']);
  assert.deepEqual([(await status(EVE)).loaded, (await status(EVE)).unlocked], [31, true]); // 20 + 4 + 7, the 30 was refunded
  assert.deepEqual(await fill(), { ok: true, weeks: 0, finished: true });
  assert.equal(asked.length, 4);
  // Signing up later gives the old deposits nothing but the unlock.
  const late = await createSignupSession({ roomCode: room.room_code, name: 'Eve', phone: EVE, email: `b${EVE}@example.test`, password: 'TestOnly123', playerMobileId: 'B-EVE' });
  assert.equal((await verifySignupOtp(EVE, late.otpCode)).success, true);
  await db.query("UPDATE applications SET status = 'approved', id_needed = 0 WHERE phone = ?", [EVE]);
  // The same deposit in the sync's record, or in the old upload, counts once.
  const synced = (reference, id, kind, amount) => db.query(
    `INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, transaction_status, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd)
     VALUES (?, ?, 1, ?, 'send', ?, 'Completed', ?, '2026-10-18 10:00:00', '2026-10-18 06:00:00', ?)`, [reference, id, EVE, kind, room.room_code, amount]);
  await synced('it-past-7', 'it-past-7', 'payment', 7);
  await db.query("INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id, source) VALUES ('it-past-1', ?, 'send', NOW(), 20, 'Completed', '6326749', 1, 'csv')", [EVE]);
  assert.equal((await status(EVE)).loaded, 31);
  // A refund that only the sync saw takes the old deposit off again.
  await synced('it-past-6b', 'it-past-6', 'refund', 4);
  assert.deepEqual([(await status(EVE)).loaded, (await status(EVE)).tier, await points(EVE)], [27, 'Bronze', 0]);
  await db.query("DELETE FROM transactions WHERE transaction_id = 'it-past-1'");
  const { applyPayfeRewards } = require('./payfeRewards');
  await db.query("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (1, 1, '2026-10-01', 'it') ON DUPLICATE KEY UPDATE enabled = 1, start_date = '2026-10-01'");
  const rewardsConn = await db.getConnection();
  await applyPayfeRewards(rewardsConn, 1, { full: true });
  rewardsConn.release();
  await db.query('DELETE FROM game_room_payfe_rewards WHERE game_room_id = 1');
  assert.deepEqual([(await status(EVE)).unlocked, (await status(EVE)).tier, await points(EVE)], [true, 'Bronze', 0]);
  assert.equal((await one('SELECT COUNT(*) AS n FROM transactions WHERE phone = ?', [EVE])).n, 0);
  await db.query("DELETE FROM transactions WHERE source = 'payfe'");

  // ---------- Locked: nothing free ----------
  const prizes = [5, 50, 10, 25, 15, 100, 20, 30].map((value, index) => ({ points: value, chance: [28, 4, 24, 8, 16, 2, 12, 6][index] }));
  assert.equal((await call('PUT', 'spin/settings', staff, { enabled: true, dailyPoints: 100000, prizes })).status, 200);
  await db.query("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('Sign in', 'x', 'Login Streak', 1, 1000, 'Active', 1)");
  assert.equal((await call('GET', 'spin/me', ann)).body.spin, null);
  assert.equal((await call('POST', 'spin', ann)).body.code, 'BONUS_LOCKED');
  await recordCustomerLogin(ANN, 1);
  assert.equal(await points(ANN), 0);
  const posted = await call('POST', 'feed/posts', staff, { body: 'Tell us your favorite game', imageIds: [], reward: { amount: 5, spots: 10, days: 1 } });
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const post = posted.body.post.id;
  assert.equal((await call('POST', `feed/posts/${post}/comments`, ann, { body: 'Dragon' })).status, 201);
  assert.equal(await points(ANN), 0);
  assert.equal((await one('SELECT COUNT(*) AS n FROM feed_comment_awards')).n, 0); // no spot taken either
  await db.query("INSERT INTO feed_comment_awards (post_id, game_room_id, phone, comment_id, place, points, status) SELECT ?, 1, ?, MAX(id), 99, 600, 'given' FROM feed_comments", [post, ANN]);
  const claim = { amount: 5, game: 'Golden Dragon', gameUsername: 'annplays', note: '' };
  assert.equal((await call('POST', 'game-credit/me/requests', ann, claim)).body.code, 'BONUS_LOCKED');
  assert.equal(await points(ANN), 600); // points they have stay
  assert.equal((await call('GET', 'bonus/me', ann)).body.bonus.unlocked, false);

  // ---------- Unlocked by hand, and taken back ----------
  assert.equal((await call('PUT', `bonus/players/${ANN}`, ann, { unlocked: true })).status, 403);
  assert.equal((await call('PUT', `bonus/players/${ANN}`, staff, { unlocked: 'yes' })).status, 400);
  assert.equal((await call('PUT', 'bonus/players/19995550000', staff, { unlocked: true })).status, 404);
  const opened = await call('PUT', `bonus/players/${ANN}`, staff, { unlocked: true });
  assert.deepEqual([opened.body.bonus.unlocked, opened.body.bonus.unlockedBy], [true, 'IT Super']);
  const request = await call('POST', 'game-credit/me/requests', ann, claim);
  assert.equal(request.status, 201, JSON.stringify(request.body));
  await call('PUT', `bonus/players/${ANN}`, staff, { unlocked: false });
  assert.equal((await status(ANN)).unlocked, false);
  // Locked again meanwhile: staff cannot pay it out, but can still reject it.
  assert.equal((await call('POST', `game-credit/requests/${request.body.request.id}/complete`, staff)).body.code, 'BONUS_LOCKED');
  assert.equal((await call('POST', `game-credit/requests/${request.body.request.id}/reject`, staff, { reason: 'Not loaded yet' })).status, 200);

  // ---------- Bronze: $25 in 30 days ----------
  await payfe(BEN, 25);
  await recordCustomerLogin(BEN, 1); // the $10 mission
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [1000, 15]);
  await recordCustomerLogin(BEN, 1); // once a day, as before
  assert.equal(await points(BEN), 1000);
  await call('POST', `feed/posts/${post}/comments`, ben, { body: 'Magic' });
  assert.equal((await status(BEN)).left, 10);

  // A promo gives what is left, not more.
  const happy = { enabled: true, players: 0, minDeposit: 50, points: 3000, times: 0, approval: false, noLimit: false, title: '', fromHour: 0, toHour: 24, days: [0, 1, 2, 3, 4, 5, 6], lastDay: null };
  assert.equal((await call('PUT', 'promos/happy_hour', staff, happy)).status, 200);
  await db.query("UPDATE promo_runs SET started_at = DATE_SUB(started_at, INTERVAL 1 HOUR), versions = JSON_SET(versions, '$[0].at', '2026-01-01 00:00:00')");
  const send = (phone, id, minutesAgo) => db.query("INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, transaction_status, gr_name, game_room_id, source) VALUES (?, ?, 'send', ?, 60, 'Completed', '6326749', 1, 'csv')", [id, phone, toEasternWallTime(new Date(Date.now() - minutesAgo * 60000).toISOString())]);
  await send(BEN, 'it-bonus-p1', 30);
  await send(BEN, 'it-bonus-p2', 25);
  await processPromos();
  const awards = (await db.query("SELECT points FROM promo_awards WHERE phone = ? AND status = 'given'", [BEN]))[0].map((row) => Number(row.points));
  assert.deepEqual(awards, [1000]); // two deposits at once: $10 was left, for the first
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [2500, 0]);
  await processPromos();
  assert.equal(await points(BEN), 2500);
  assert.equal((await call('POST', 'spin', ben)).body.code, 'BONUS_LIMIT');
  assert.equal((await call('GET', 'spin/me', ben)).body.spin, null);

  // ---------- Promos that skip the limit: Ben has nothing left, and still gets the full points ----------
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, noLimit: 'yes' })).status, 400);
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, noLimit: true })).body.promo.rules.noLimit, true);
  await send(BEN, 'it-bonus-p3', -1);
  await processPromos();
  await processPromos();
  assert.deepEqual([await points(BEN), (await status(BEN)).left, (await status(BEN)).used], [5500, 0, 25]); // 3,000 more, not counted in the $25
  assert.equal((await call('POST', 'spin', ben)).body.code, 'BONUS_LIMIT'); // everything else keeps the limit
  // After approval: waits with the full points and is given in full, also when it is taken back and given again.
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, noLimit: true, approval: true })).status, 200);
  await db.query("UPDATE promo_runs SET versions = JSON_SET(versions, '$[2].at', ?)", [toEasternWallTime(new Date(Date.now() + 90000).toISOString())]);
  await send(BEN, 'it-bonus-p4', -2);
  await processPromos();
  const waiting = await one("SELECT id, points FROM promo_awards WHERE phone = ? AND status = 'waiting'", [BEN]);
  assert.equal(Number(waiting.points), 3000);
  for (const action of ['approve', 'remove', 'restore']) assert.equal((await call('POST', `promos/awards/${waiting.id}/${action}`, staff)).status, 200);
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [8500, 0]);
  // The login bonus and the comment reward have the same switch.
  const login = { enabled: true, players: 5, points: 700, title: '' };
  assert.equal((await call('PUT', 'promos/login_bonus', staff, login)).body.promo.rules.noLimit, false);
  assert.equal((await call('GET', 'promos/me', ben)).body.promos.find((promo) => promo.kind === 'login_bonus').held, 'limit');
  assert.equal((await call('PUT', 'promos/login_bonus', staff, { ...login, noLimit: true })).status, 200);
  await call('GET', 'promos/me', ben);
  assert.equal(await points(BEN), 9200);
  await call('POST', `feed/manage/rewards/${post}/stop`, staff);
  const free = (await call('POST', 'feed/posts', staff, { body: 'Again', reward: { amount: 6, spots: 5, days: 1, noLimit: true } })).body.post;
  assert.equal(free.reward.noLimit, true);
  await call('POST', `feed/posts/${free.id}/comments`, ben, { body: 'Me' });
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [9800, 0]);
  // The $25 loaded and the ID check still come first.
  const { allowed, decide, heldBy } = require('./bonusRules');
  const player = { loaded: 24, byHand: false, tier: 'Bronze', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 100 };
  assert.deepEqual([allowed(decide(player), 3000, true), heldBy(decide(player), true)], [0, 'locked']);
  assert.deepEqual([allowed(decide({ ...player, loaded: 50, idCheck: 'needed' }), 3000, true), heldBy(decide({ ...player, loaded: 50, idCheck: 'needed' }), true)], [0, 'id']);
  // Back to where Ben was, for what follows.
  await db.query("DELETE FROM promo_awards WHERE transaction_id IN ('it-bonus-p3', 'it-bonus-p4') OR kind = 'login_bonus'");
  await db.query("DELETE FROM transactions WHERE transaction_id IN ('it-bonus-p3', 'it-bonus-p4')");
  await db.query('DELETE FROM feed_comment_awards WHERE post_id = ?', [free.id]);
  await db.query("UPDATE promo_settings SET enabled = 0 WHERE kind = 'login_bonus'");
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [2500, 0]);

  // Birthday money is part of the same $25.
  const grant = async (phone) => (await db.query('INSERT INTO birthday_freeplay_grants (customer_phone, grant_year, birthday_date, game_room_id) VALUES (?, ?, ?, 1)', [phone, Number(easternDateString().slice(0, 4)), easternDateString()]))[0].insertId;
  const bens = await grant(BEN);
  assert.equal((await call('POST', `birthday/freeplay/${bens}/give`, staff, { amount: 25 })).body.code, 'BONUS_LIMIT');
  await payfe(CAT, 30);
  const cats = await grant(CAT);
  assert.equal((await call('POST', `birthday/freeplay/${cats}/give`, staff, { amount: 26 })).body.code, 'BONUS_LIMIT');
  const listed = (await call('GET', 'birthday/freeplay', staff)).body.grants;
  assert.deepEqual(listed.map((row) => [row.phone, row.bonus.left]).sort(), [[BEN, 0], [CAT, 25]]);
  assert.equal((await call('POST', `birthday/freeplay/${cats}/give`, staff, { amount: 20 })).status, 200);
  assert.equal((await status(CAT)).left, 5);
  await recordCustomerLogin(CAT, 1); // the $10 mission gives the $5 that is left
  assert.equal(await points(CAT), 500);
  assert.equal((await call('POST', 'spin', cat)).body.code, 'BONUS_LIMIT');

  // Locked players get no birthday money.
  const anns = await grant(ANN);
  assert.equal((await call('POST', `birthday/freeplay/${anns}/give`, staff, { amount: 5 })).body.code, 'BONUS_LOCKED');

  // ---------- Referrals ----------
  const invite = async (inviter, friend) => (await db.query(
    "INSERT INTO referrals (game_room_id, inviter_phone, friend_phone, code, status, joined_at_eastern, joined_at_utc, qualified_at_utc) VALUES (1, ?, ?, 'TESTCOD', 'waiting', '2026-01-01', '2026-01-01', '2026-01-02')", [inviter, friend]))[0].insertId;
  await db.query('INSERT INTO referral_settings (game_room_id, enabled, require_id, min_deposit, inviter_reward, friend_reward, monthly_limit, regular_deposits, updated_at, updated_by) VALUES (1, 1, 0, 1, 5, 0, 3, 0, NOW(), \'IT\') ON DUPLICATE KEY UPDATE enabled = 1, require_id = 0, min_deposit = 1, inviter_reward = 5, friend_reward = 0, regular_deposits = 0');
  const byAnn = await invite(ANN, BEN);
  assert.equal((await call('POST', `referrals/${byAnn}/approve`, staff)).body.code, 'BONUS_LOCKED');
  await db.query('DELETE FROM referrals');
  const byBen = await invite(BEN, ANN);
  assert.equal((await call('POST', `referrals/${byBen}/approve`, staff)).body.code, 'BONUS_LIMIT');

  // ---------- Silver: no limit any more, also for deposits that were waiting ----------
  await tier(BEN, 'Silver');
  assert.equal((await status(BEN)).left, null);
  assert.equal((await call('POST', `referrals/${byBen}/approve`, staff)).status, 200);
  assert.equal(await points(BEN), 3000);
  assert.equal((await call('POST', 'spin', ben)).status, 200);
  await processPromos();
  assert.equal(Number((await one("SELECT SUM(points) AS n FROM promo_awards WHERE phone = ? AND status = 'given'", [BEN])).n), 4000);

  // ---------- Two missions near the limit: the one already paid is not taken off again ----------
  const DEE = '12125550604';
  if (!(await one('SELECT phone FROM applications WHERE phone = ?', [DEE]))) {
    const created = await createSignupSession({ roomCode: room.room_code, name: 'Dee', phone: DEE, email: `b${DEE}@example.test`, password: 'TestOnly123', playerMobileId: 'B-125550604' });
    assert.equal((await verifySignupOtp(DEE, created.otpCode)).success, true);
  }
  await db.query("UPDATE applications SET status = 'approved', id_needed = 0 WHERE phone = ?", [DEE]);
  await payfe(DEE, 30);
  await db.query("UPDATE daily_missions SET reward_points = 10 WHERE title = 'Sign in'");
  await recordCustomerLogin(DEE, 1);
  assert.equal((await call('POST', `birthday/freeplay/${await grant(DEE)}/give`, staff, { amount: 24.85 })).status, 200);
  await db.query("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('Sign in too', 'x', 'Login Streak', 1, 20, 'Active', 1)");
  await recordCustomerLogin(DEE, 1);
  assert.deepEqual((await db.query('SELECT points FROM customer_points_ledger WHERE phone = ? ORDER BY id', [DEE]))[0].map((row) => Number(row.points)), [10, 5]);

  // ---------- Each player's own 30 days start from zero ----------
  const signedUp = (phone, daysAgo) => db.query('UPDATE applications SET signed_up_at_utc = UTC_TIMESTAMP() - INTERVAL ? DAY WHERE phone = ? AND game_room_id = 1', [daysAgo, phone]);
  const backTo = (daysAgo) => db.query('UPDATE birthday_freeplay_grants SET given_at = NOW() - INTERVAL ? DAY WHERE customer_phone = ?', [daysAgo, CAT]);
  await signedUp(CAT, 35); // the second 30 days began 5 days ago
  await backTo(6);
  assert.equal((await status(CAT)).left, 20, 'given on day 29: not counted any more');
  await backTo(4);
  assert.equal((await status(CAT)).left, 0, 'given on day 31: counted');
  const { addDays } = require('./easternTime');
  assert.equal((await status(CAT)).resetsOn, addDays(easternDateString(new Date(Date.now() - 35 * 86400000)), 60));
  assert.equal((await status(CAT)).left, 0);
  await db.query("UPDATE birthday_freeplay_grants SET given_at = DATE_SUB(given_at, INTERVAL 40 DAY) WHERE customer_phone = ?", [CAT]);
  assert.equal((await status(CAT)).left, 20);
  await db.query('UPDATE customer_points_ledger SET created_at = DATE_SUB(created_at, INTERVAL 40 DAY) WHERE phone = ?', [CAT]);
  assert.equal((await status(CAT)).left, 25);
  const later = new Date(Date.now() + 40 * 86400000);
  assert.equal((await bonusStatus(db, BEN, 1, { now: later })).used, 0);
});

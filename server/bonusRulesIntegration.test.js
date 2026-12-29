// End to end on a real, empty database: only runs with BONUS_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.BONUS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The $25 rules, in everything that gives something free', { skip: !ready && 'needs BONUS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'bonus-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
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
    for (const table of ['bonus_unlocks', 'daily_spins', 'promo_awards', 'promo_settings', 'promo_runs', 'feed_comment_awards', 'feed_comment_rewards', 'feed_comments', 'feed_posts', 'customer_points_ledger', 'customer_login_days', 'birthday_freeplay_grants', 'customer_birthdays', 'game_credit_requests', 'referrals', 'payfe_transactions', 'transactions', 'customer_usage', 'tier_welcome_month', 'daily_missions', 'notifications']) await db.query(`DELETE FROM ${table}`);
    await resetSignupState();
  };
  await clean();
  await db.query('INSERT INTO game_credit_settings (game_room_id, points_per_dollar, claim_day) VALUES (1, 100, NULL) ON DUPLICATE KEY UPDATE points_per_dollar = 100, claim_day = NULL');
  await db.query('INSERT INTO game_credit_options (game_room_id, amount_dollars, is_active) VALUES (1, 5, 1) ON DUPLICATE KEY UPDATE is_active = 1');
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-bonus', 'it-bonus@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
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
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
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

  // ---------- Bronze: $25 a month ----------
  await payfe(BEN, 25);
  await recordCustomerLogin(BEN, 1); // the $10 mission
  assert.deepEqual([await points(BEN), (await status(BEN)).left], [1000, 15]);
  await recordCustomerLogin(BEN, 1); // once a day, as before
  assert.equal(await points(BEN), 1000);
  await call('POST', `feed/posts/${post}/comments`, ben, { body: 'Magic' });
  assert.equal((await status(BEN)).left, 10);

  // A promo gives what is left, not more.
  const happy = { enabled: true, players: 0, minDeposit: 50, points: 3000, times: 0, approval: false, title: '', fromHour: 0, toHour: 24, days: [0, 1, 2, 3, 4, 5, 6], lastDay: null };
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
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [DEE]);
  await payfe(DEE, 30);
  await db.query("UPDATE daily_missions SET reward_points = 10 WHERE title = 'Sign in'");
  await recordCustomerLogin(DEE, 1);
  assert.equal((await call('POST', `birthday/freeplay/${await grant(DEE)}/give`, staff, { amount: 24.85 })).status, 200);
  await db.query("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('Sign in too', 'x', 'Login Streak', 1, 20, 'Active', 1)");
  await recordCustomerLogin(DEE, 1);
  assert.deepEqual((await db.query('SELECT points FROM customer_points_ledger WHERE phone = ? ORDER BY id', [DEE]))[0].map((row) => Number(row.points)), [10, 5]);

  // ---------- A new month starts from zero ----------
  assert.equal((await status(CAT)).left, 0);
  await db.query("UPDATE birthday_freeplay_grants SET given_at = DATE_SUB(given_at, INTERVAL 40 DAY) WHERE customer_phone = ?", [CAT]);
  assert.equal((await status(CAT)).left, 20);
  await db.query('UPDATE customer_points_ledger SET created_at = DATE_SUB(created_at, INTERVAL 40 DAY) WHERE phone = ?', [CAT]);
  assert.equal((await status(CAT)).left, 25);
  const later = new Date(Date.now() + 40 * 86400000);
  assert.equal((await bonusStatus(db, BEN, 1, { now: later })).used, 0);
});

// End to end on a real, empty database: only runs with REFERRALS_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.REFERRALS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Refer a Friend, from sign-up to reward and refund', { skip: !ready && 'needs REFERRALS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'referrals-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { processReferrals } = require('./referrals');
  const { getPointsSummary } = require('./gameCredit');
  const { toEasternWallTime } = require('./easternTime');

  const INVITER = '12125550101';
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  const forgetIds = () => db.query("DELETE FROM customer_birthdays WHERE verified_by = 'IT Super'");
  await forgetIds();
  await resetSignupState();
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-referrals', 'it-referrals@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-referrals'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-referrals'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-referrals', name: 'IT Super', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await forgetIds();
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/referrals${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const signUp = async (phone, extra = {}) => {
    const created = await createSignupSession({
      roomCode: room.room_code, name: `Friend ${'ABCDEFGHJK'[Number(phone.slice(-1))]}`, phone, email: `f${phone}@example.test`,
      password: 'TestOnly123', playerMobileId: `M-${phone.slice(-9)}`, ...extra,
    });
    if (created.success) assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    return created;
  };
  const approve = (phone) => db.query("UPDATE applications SET status = 'approved', id_needed = 0 WHERE phone = ?", [phone]);
  // As when a supervisor approves the ID on the Birthday Freeplay page.
  const verify = (phone) => db.query("INSERT INTO customer_birthdays (customer_phone, date_of_birth, verified_by, game_room_id) VALUES (?, '1990-05-05', 'IT Super', 1)", [phone]);
  let nextId = 0;
  const deposit = (phone, amount, { daysAgo = 0, beforeFees = null } = {}) => db.query(
    `INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, amount_before_fees, transaction_status, gr_name, game_room_id)
     VALUES (?, ?, 'send', ?, ?, ?, 'Completed', '6326749', 1)`,
    [`it-ref-${nextId += 1}`, phone, toEasternWallTime(new Date(Date.now() + 1000 - daysAgo * 86400000).toISOString()), amount, beforeFees],
  );
  const referral = (phone) => one('SELECT * FROM referrals WHERE friend_phone = ?', [phone]);
  const requests = async () => Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_role = 'supervisor' AND recipient_id = ? AND event_key LIKE 'referral:%'", [String(supervisor.id)])).n);
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'referral:%'");

  await signUp(INVITER, { name: 'Ivy Inviter' });
  const player = signCustomerToken(INVITER, 1);
  assert.equal((await call('GET', '/me', player)).status, 403, 'not before approval');
  await approve(INVITER);
  const mine = (await call('GET', '/me', player)).body;
  assert.match(mine.code, /^[A-Z2-9]{7}$/);
  assert.equal((await call('GET', '/me', player)).body.code, mine.code);
  assert.deepEqual([mine.rules.requireId, mine.rules.minDeposit, mine.rules.inviterReward, mine.rules.friendReward, mine.rules.monthlyLimit, mine.rules.regularDeposits], [true, 50, 5, 0, 3, 3]);

  // First with the ID check switched on, further down without it.
  const idCheck = (on) => db.query('UPDATE referral_settings SET require_id = ? WHERE game_room_id = 1', [on]);
  await idCheck(1);

  const looked = await call('GET', `/code/${mine.code}`);
  assert.deepEqual([looked.body.inviterName, looked.body.friendReward, looked.body.phone], ['Ivy', 0, undefined]);
  assert.equal((await call('GET', '/code/ZZZZZZZ')).status, 404);

  // A wrong code stops the sign-up; the right one links the friend.
  assert.equal((await signUp('12125550110', { referralCode: 'ZZZZZZZ' })).code, 'INVALID_REFERRAL_CODE');
  const friends = ['12125550111', '12125550112', '12125550113', '12125550114'];
  for (const phone of friends) assert.equal((await signUp(phone, { referralCode: mine.code.toLowerCase() })).success, true);
  // The same person with a second number.
  await signUp('12125550115', { referralCode: mine.code, email: `f${friends[0]}@example.test` });
  assert.equal((await referral('12125550115')).status, 'blocked');

  // Deposited, but the inviter is not a regular player: supervisors are not asked.
  await approve(friends[0]);
  await deposit(friends[0], 48.5, { beforeFees: 50 });
  await processReferrals();
  assert.equal(await requests(), 0);
  assert.equal((await call('GET', '/me', player)).body.friends.at(-1).stage, 'needs_id');
  await verify(friends[0]);
  assert.equal((await call('GET', '/me', player)).body.friends.at(-1).stage, 'not_regular');
  const id = (await referral(friends[0])).id;
  assert.equal((await call('POST', `/${id}/approve`, staff)).body.code, 'NOT_READY');

  // Old deposits do not make a regular player; three recent ones do.
  await deposit(INVITER, 10, { daysAgo: 40 });
  await deposit(INVITER, 10);
  await deposit(INVITER, 10);
  await processReferrals();
  assert.equal(await requests(), 0);
  await deposit(INVITER, 10);
  await processReferrals();
  await processReferrals();
  assert.equal(await requests(), 1, 'asked once');
  assert.equal(await points(INVITER), 0, 'nothing is paid before approval');

  // Only this room's supervisors can approve; only the player who invited is paid, once.
  assert.equal((await call('POST', `/${id}/approve`, player)).status, 403);
  const [first, second] = await Promise.all([call('POST', `/${id}/approve`, staff), call('POST', `/${id}/approve`, staff)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const rate = (await call('GET', '/manage', staff)).body.pointsPerDollar;
  assert.equal(await points(INVITER), 5 * rate);
  assert.equal(await points(friends[0]), 0);

  // Three a month: two more are paid, the fourth is not even asked about.
  for (const phone of friends.slice(1, 3)) {
    await approve(phone);
    await deposit(phone, 60);
    await processReferrals();
    assert.equal((await referral(phone)).qualified_at_utc, null, 'a deposit without the ID check is not enough');
    await verify(phone);
    await processReferrals();
    assert.equal((await call('POST', `/${(await referral(phone)).id}/approve`, staff)).status, 200);
  }
  await approve(friends[3]);
  await idCheck(0);
  await deposit(friends[3], 25);
  await processReferrals();
  assert.equal((await call('GET', '/me', player)).body.friends.find((row) => row.stage === 'approved')?.name, 'Friend', '$25 is not enough');
  await deposit(friends[3], 25);
  await processReferrals();
  assert.equal(await requests(), 3);
  const list = (await call('GET', '/manage', staff)).body;
  assert.equal(list.referrals.find((row) => row.friend.phone === friends[3]).stage, 'next_month');
  assert.equal(list.totals.costThisMonth, 15);

  // A refund takes the reward back and frees a place this month.
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE phone = ?", [friends[0]]);
  assert.equal((await processReferrals()).takenBack, 1);
  assert.equal(await points(friends[0]), 0);
  assert.equal(await points(INVITER), 10 * rate);
  await processReferrals();
  assert.equal(await requests(), 4, 'the fourth friend can now be approved');

  // Blocking a paid referral takes it back; allowing it asks again.
  const paid = (await referral(friends[1])).id;
  assert.equal((await call('POST', `/${paid}/block`, staff)).status, 200);
  assert.equal(await points(INVITER), 5 * rate);
  assert.equal((await call('POST', `/${paid}/allow`, staff)).status, 200);
  assert.equal((await processReferrals()).toApprove, 1);

  // Settings: checked, saved, and off means the code stops working.
  const settings = { enabled: false, requireId: false, minDeposit: 30, inviterReward: 10, friendReward: 0, monthlyLimit: 5, regularDeposits: 1 };
  assert.equal((await call('PUT', '/settings', staff, { ...settings, minDeposit: 0 })).status, 400);
  const saved = (await call('PUT', '/settings', staff, settings)).body.settings;
  assert.deepEqual([saved.minDeposit, saved.requireId], [30, false]);
  assert.equal((await call('GET', `/code/${mine.code}`)).status, 404);
  await db.query('UPDATE referral_settings SET enabled = 1, require_id = 0, min_deposit = 50, inviter_reward = 5, friend_reward = 0, monthly_limit = 3, regular_deposits = 3 WHERE game_room_id = 1');
});

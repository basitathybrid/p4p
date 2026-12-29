// On a real database: only runs with CHAMPIONSHIP_IT=1, NODE_ENV=test and a migrated *_test database.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CHAMPIONSHIP_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Referral Championship, from switching on to the winner', { skip: !ready && 'needs CHAMPIONSHIP_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'championship-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { processPush } = require('./pushNotifications');
  const { easternDateString, addDays } = require('./easternTime');

  const [ANN, BOB] = ['12125550201', '12125550202'];
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const clean = async () => { await db.query('DELETE FROM championships'); await db.query("DELETE FROM promo_pictures WHERE kind = 'championship'"); await db.query("DELETE FROM notifications WHERE event_key LIKE '%promo:champion%'"); await db.query('DELETE FROM championship_exclusions'); await db.query("DELETE FROM push_subscriptions WHERE phone LIKE '121255502%'"); await db.query("DELETE FROM push_log WHERE push_key LIKE 'championship:%'"); await resetSignupState(); };
  await clean();
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-champ', 'it-champ@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-champ'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-champ'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-champ', name: 'IT Super', gameRoomId: 1 });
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
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const signUp = async (phone, name, referralCode) => {
    const created = await createSignupSession({ roomCode: room.room_code, name, phone, email: `c${phone}@example.test`, password: 'TestOnly123', playerMobileId: `C-${phone.slice(-9)}`, referralCode });
    assert.equal(created.success, true, JSON.stringify(created));
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  };
  const approve = (phone) => db.query("UPDATE applications SET status = 'approved', reviewed_at = NOW() WHERE phone = ? AND game_room_id = 1", [phone]);
  const token = (phone) => signCustomerToken(phone, 1);
  // Signed in on `count` days, the last one now. The contest below started a week ago.
  const signedIn = async (phone, count) => {
    for (let ago = 0; ago < count; ago += 1) await db.query('INSERT INTO customer_login_days (phone, activity_date, game_room_id, created_at) VALUES (?, ?, 1, NOW() - INTERVAL ? DAY) ON DUPLICATE KEY UPDATE created_at = VALUES(created_at)', [phone, addDays(easternDateString(), -ago), ago]);
  };
  const today = easternDateString();
  const rules = { start: addDays(today, -7), end: addDays(today, 7), loginDays: 5, minReferrals: 2 };

  await signUp(ANN, 'Ann Example'); await signUp(BOB, 'Bob Example');
  await approve(ANN); await approve(BOB);

  // Off: nothing for players.
  assert.equal((await call('GET', 'championship/me', token(ANN))).status, 404);
  assert.equal((await call('GET', 'championship/manage')).status, 401);
  assert.ok([401, 403].includes((await call('GET', 'championship/manage', token(ANN))).status));
  const first = (await call('GET', 'championship/manage', staff)).body.contest;
  assert.deepEqual([first.enabled, first.removed, first.rules.start, first.rules.loginDays], [false, true, '2027-01-01', 5]);
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, loginDays: 0, enabled: true })).status, 400);
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, start: addDays(today, -30), end: addDays(today, -1), enabled: true })).status, 400);

  // On, even though Refer a Friend (the paid bonus) is off.
  await db.query('UPDATE referral_settings SET enabled = 0 WHERE game_room_id = 1');
  // Open apps see that something changed, and fetch it without a reload.
  const mark = async () => (await call('GET', 'updates', token(ANN))).body.mark;
  const before = await mark();
  assert.equal(await mark(), before);
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, enabled: true })).status, 200);
  assert.notEqual(await mark(), before);
  assert.equal((await call('GET', 'features', token(ANN))).body.features?.promos ?? true, true);
  const mine = (await call('GET', 'championship/me', token(ANN))).body;
  assert.deepEqual([mine.state, mine.me.rank, mine.top.length, mine.code.length], ['on', null, 0, 7]);
  assert.equal((await call('GET', 'promos/me', token(ANN))).body.championship.state, 'on');
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, minReferrals: 1, enabled: true })).status, 409);
  const looked = await call('GET', `referrals/code/${mine.code}`);
  assert.deepEqual([looked.status, looked.body.friendReward], [200, 0]);

  // The prize: a TV until staff change it, before the first day only; its picture can change at any time.
  assert.equal(mine.rules.prizeName, '55” Smart TV');
  const ps5 = { prizeName: 'PS5', prizeFull: 'Sony PlayStation 5', prizeValue: 499.99 };
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, ...ps5, enabled: true })).body.code, 'RUNNING');
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, ...ps5, prizeValue: 0, enabled: false })).status, 400);
  const upload = (type, bytes) => fetch(`http://127.0.0.1:${server.address().port}/api/promo-picture/championship`, { method: 'PUT', headers: { Authorization: `Bearer ${staff}`, 'Content-Type': type }, body: Buffer.from(bytes, 'base64') });
  assert.equal((await upload('image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')).status, 200);
  const pictured = (await call('GET', 'championship/me', token(ANN))).body.picture;
  assert.equal(pictured.cutout, true);
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/promo-picture/1/championship/image?v=${pictured.version}`)).headers.get('content-type'), 'image/png');
  assert.deepEqual((await call('GET', 'promos/me', token(ANN))).body.championship.picture, pictured);

  // One phone notification, a minute after it was switched on.
  await db.query("INSERT INTO push_subscriptions (phone, endpoint_hash, endpoint, p256dh, auth, promos) VALUES (?, REPEAT('c', 64), 'https://fcm.googleapis.com/x', 'k', 'a', 1) ON DUPLICATE KEY UPDATE phone = VALUES(phone), active = 1", [ANN]);
  const told = async () => { const titles = []; await processPush({ send: async (device, message) => { titles.push(message.title); return 'sent'; } }); return titles.filter((title) => title.includes('Smart TV')).length; };
  assert.equal(await told(), 0);
  await db.query('UPDATE championships SET switched_on_utc = UTC_TIMESTAMP() - INTERVAL 2 MINUTE');
  assert.deepEqual([await told(), await told()], [1, 0]);

  // Friends join with the links.
  const bobCode = (await call('GET', 'championship/me', token(BOB))).body.code;
  const annFriends = ['12125550211', '12125550212', '12125550213'];
  for (const phone of annFriends) await signUp(phone, 'Friend Ofann', mine.code);
  await signUp('12125550221', 'Friend Ofbob', bobCode);
  let ann = (await call('GET', 'championship/me', token(ANN))).body.me;
  assert.deepEqual([ann.qualified, ann.pending, ann.rank], [0, 3, null]);

  // Approved and five days: qualified. Four days: not yet.
  for (const phone of annFriends) await approve(phone);
  await approve('12125550221');
  await signedIn(annFriends[0], 5); await signedIn(annFriends[1], 5); await signedIn(annFriends[2], 4); await signedIn('12125550221', 5);
  const bob = (await call('GET', 'championship/me', token(BOB))).body;
  assert.deepEqual([bob.me.qualified, bob.me.rank], [1, 2]);
  assert.deepEqual(bob.top.map((player) => [player.rank, player.name, player.qualified, player.you]), [[1, 'Ann E.', 2, false], [2, 'Bob E.', 1, true]]);
  assert.ok(!JSON.stringify(bob).includes(ANN), 'no phone numbers of others');

  // Staff take a referral out, put it back, then the whole player.
  const board = (await call('GET', 'championship/manage', staff)).body.contest.players;
  const referral = board[0].referrals.find((friend) => friend.stage === 'qualified').id;
  assert.equal((await call('PUT', 'championship/exclusions', staff, { phone: BOB, referralId: referral, out: true })).status, 404);
  const out = (await call('PUT', 'championship/exclusions', staff, { phone: ANN, referralId: referral, out: true })).body.contest.players;
  assert.equal(out.find((player) => player.phone === ANN).qualified, 1);
  await call('PUT', 'championship/exclusions', staff, { phone: ANN, referralId: referral, out: false });
  await call('PUT', 'championship/exclusions', staff, { phone: ANN, out: true });
  ann = (await call('GET', 'championship/me', token(ANN))).body.me;
  assert.deepEqual([ann.out, ann.rank], [true, null]);
  await call('PUT', 'championship/exclusions', staff, { phone: ANN, out: false });

  // No points or money moved for any of this.
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM referrals WHERE status = 'rewarded'")).n), 0);

  // The winner: only after the end, only the first, only with enough referrals.
  assert.equal((await call('POST', 'championship/winner', staff, { phone: ANN })).status, 409);
  const over = (changes) => db.query('UPDATE championships SET rules = ? WHERE game_room_id = 1', [JSON.stringify({ ...rules, ...ps5, start: addDays(today, -8), end: addDays(today, -1), ...changes })]);
  // Everything a day earlier, so that it lies inside the days that are over.
  await db.query("UPDATE referrals SET joined_at_eastern = joined_at_eastern - INTERVAL 6 DAY, joined_at_utc = joined_at_utc - INTERVAL 6 DAY WHERE inviter_phone IN (?, ?)", [ANN, BOB]);
  await db.query('UPDATE applications SET reviewed_at = reviewed_at - INTERVAL 6 DAY WHERE phone LIKE ?', ['121255502%']);
  await db.query('UPDATE customer_login_days SET activity_date = activity_date - INTERVAL 2 DAY, created_at = created_at - INTERVAL 2 DAY WHERE phone LIKE ? ORDER BY activity_date', ['121255502%']);
  await over({ minReferrals: 3 });
  assert.equal((await call('POST', 'championship/winner', staff, { phone: ANN })).body.code, 'NO_WINNER');
  await over({});
  assert.equal((await call('POST', 'championship/winner', staff, { phone: BOB })).body.code, 'ALREADY_CHANGED');
  assert.equal((await call('POST', 'championship/winner', staff, { phone: ANN })).status, 200);
  assert.equal((await call('POST', 'championship/winner', staff, { phone: ANN })).status, 409);
  assert.deepEqual((await call('GET', 'championship/me', token(BOB))).body.winner, { name: 'Ann E.', qualified: 2 });
  assert.equal((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND event_key LIKE '%promo:champion%'", [ANN])).n, 1);
  assert.equal((await one("SELECT title FROM notifications WHERE recipient_id = ? AND event_key LIKE '%promo:champion%'", [ANN])).title, 'You won the PS5! 🏆');
  // A finished contest keeps its prize; the next one can have another.
  const done = { ...rules, start: addDays(today, -8), end: addDays(today, -1) };
  assert.equal((await call('PUT', 'championship/settings', staff, { ...done, ...ps5, prizeName: 'iPhone', enabled: true })).body.code, 'FINISHED');
  const next = (await call('PUT', 'championship/settings', staff, { ...rules, start: addDays(today, 1), end: addDays(today, 20), ...ps5, prizeName: ' Apple  iPhone ', enabled: false })).body.contest;
  assert.deepEqual([next.rules.prizeName, next.rules.prizeValue, next.winner], ['Apple iPhone', 499.99, null]);
  // An app that is still an older version sends no prize: it stays.
  assert.equal((await call('PUT', 'championship/settings', staff, { ...rules, start: addDays(today, 1), end: addDays(today, 21), enabled: false })).body.contest.rules.prizeName, 'Apple iPhone');

  // Deleting a player leaves nothing of them behind; removing the contest hides it.
  await call('PUT', 'championship/settings', staff, { ...rules, start: addDays(today, -6), end: addDays(today, 20), enabled: true });
  await call('PUT', 'championship/exclusions', staff, { phone: BOB, out: true });
  await db.query('UPDATE supervisors SET is_master = 1 WHERE id = ?', [supervisor.id]);
  assert.equal((await call('DELETE', `supervisor/players/${BOB}`, staff)).status, 200);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM championship_exclusions WHERE phone = ?', [BOB])).n), 0);
  assert.equal((await call('POST', 'championship/remove', staff)).body.code, 'STILL_ON');
  await call('PUT', 'championship/settings', staff, { ...rules, start: addDays(today, -6), end: addDays(today, 20), enabled: false });
  assert.equal((await call('POST', 'championship/remove', staff)).body.contest.removed, true);
  assert.equal((await call('GET', 'championship/me', token(ANN))).status, 404);
  assert.equal(await one('SELECT 1 AS found FROM referral_codes WHERE code = ?', [mine.code]).then((found) => Boolean(found)), true);
});

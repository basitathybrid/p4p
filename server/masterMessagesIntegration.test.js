// End to end on a real database: only runs with MESSAGES_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.MESSAGES_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('messages from the master account, and who must verify their birthday again', { skip: !ready && 'needs MESSAGES_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'messages-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken, signCustomerToken } = require('./auth');
  const { processPush } = require('./pushNotifications');
  const { NOTICE_KEY } = require('./birthdayAgain');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  await run('DELETE FROM game_room_features');
  await run('DELETE FROM master_messages');
  await run("DELETE FROM notifications WHERE recipient_role = 'customer'");
  await run('DELETE FROM push_log');
  await run('DELETE FROM push_subscriptions');
  await run("INSERT IGNORE INTO game_rooms (id, name, room_code) VALUES (2, 'Other Room', '7654321')").catch(() => {});
  // Nobody else in the test rooms may get in the way of the counts.
  await run("UPDATE applications SET status = 'rejected'");

  const supervisor = async (name, isMaster) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', ?, 1, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master)", [name, `${name}@example.test`, name, isMaster]);
    const [{ id }] = await run('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id, username: name, name, gameRoomId: 1 });
  };
  const [master, other] = [await supervisor('it-msg-master', 1), await supervisor('it-msg-other', 0)];
  const player = async (phone, roomId, status = 'approved') => {
    await run("INSERT IGNORE INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
    await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, status, submitted_at) VALUES (?, ?, ?, 'Message Test', ?, ?, NOW()) ON DUPLICATE KEY UPDATE status = VALUES(status)", [phone, roomId, `msg-${phone}-${roomId}`, `${phone}@example.test`, status]);
    for (const table of ['customer_birthdays', 'birthday_verifications', 'birthday_id_checks']) await run(`DELETE FROM ${table} WHERE customer_phone = ?`, [phone]);
    return phone;
  };
  const [ana, ben, cat, dan, eve] = ['12125550801', '12125550802', '12125550803', '12125550804', '12125550805'];
  await player(ana, 1); await player(ben, 1); await player(cat, 1);
  await player(dan, 1, 'pending_review');
  await player(eve, 2);
  await run('INSERT INTO customer_usage (phone, game_room_id, reward_tier) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE reward_tier = VALUES(reward_tier)', [ben, 'Gold']);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await db.end(); });
  const call = async (token, method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const notices = async () => (await run("SELECT recipient_id AS phone FROM notifications WHERE event_key LIKE 'master-message:%' ORDER BY recipient_id")).map((row) => row.phone);
  const people = async () => Object.fromEntries((await call(master, 'GET', '/supervisor/messages')).body.groups.map(({ key, players, phones }) => [key, [players, phones]]));

  // ---------- Who must verify again ----------
  const again = async (phone) => (await call(signCustomerToken(phone, 1), 'GET', '/birthday/me/again')).body.again;
  const tell = (phone, key) => run("INSERT INTO notifications (recipient_role, recipient_id, title, message, event_key, game_room_id) VALUES ('customer', ?, 'Told', 'Told', ?, 1)", [phone, key]);
  assert.equal(await again(ana), false, 'was never told');
  await tell(ana, `${NOTICE_KEY}:1`); await tell(ben, NOTICE_KEY); await tell(cat, 'birthday-verified:1');
  assert.deepEqual([await again(ana), await again(ben), await again(cat)], [true, true, false]);
  await run("INSERT INTO birthday_id_checks (session_id, customer_phone, game_room_id, started_at_utc, returned_at_utc) VALUES (UUID(), ?, 1, UTC_TIMESTAMP(), NULL)", [ana]);
  assert.equal(await again(ana), true, 'started the check and left it');
  await run('UPDATE birthday_id_checks SET returned_at_utc = UTC_TIMESTAMP() WHERE customer_phone = ?', [ana]);
  assert.equal(await again(ana), false, 'being checked');
  await run('UPDATE birthday_id_checks SET finished_at_utc = UTC_TIMESTAMP() WHERE customer_phone = ?', [ana]);
  assert.equal(await again(ana), true, 'the check did not work out');
  await run("INSERT INTO customer_birthdays (customer_phone, date_of_birth, verified_by, game_room_id) VALUES (?, '1990-01-01', 'IT', 1)", [ben]);
  assert.equal(await again(ben), false, 'verified');

  // ---------- The groups ----------
  await run("INSERT INTO push_subscriptions (phone, endpoint_hash, endpoint, p256dh, auth, promos, created_at) VALUES (?, REPEAT('a', 64), 'https://fcm.googleapis.com/ana', 'x', 'x', 1, NOW() - INTERVAL 1 HOUR)", [ana]);
  await run('DELETE FROM customer_login_days WHERE phone IN (?)', [[ana, ben, cat]]);
  await run('INSERT INTO customer_login_days (phone, activity_date, game_room_id) VALUES (?, CURDATE(), 1), (?, CURDATE() - INTERVAL 20 DAY, 1)', [ana, ben]);
  const groups = await people();
  assert.deepEqual([groups.everyone, groups.verify_again, groups.not_verified, groups.away, groups.bronze, groups.gold], [[3, 1], [1, 1], [2, 1], [2, 0], [2, 1], [1, 0]]);

  // ---------- Only the master account, and only a complete message ----------
  const key = (letter) => letter.repeat(32);
  const message = { title: ' Please  verify ', message: 'Your birthday\nagain.', group: 'verify_again', page: 'birthday', requestKey: key('a') };
  for (const [method, body] of [['GET'], ['POST', message]]) assert.equal((await call(other, method, '/supervisor/messages', body)).body.code, 'MASTER_ONLY');
  assert.ok([401, 403].includes((await call(signCustomerToken(ana, 1), 'POST', '/supervisor/messages', message)).status));
  for (const wrong of [{ title: '' }, { message: '  ' }, { title: 'x'.repeat(61) }, { message: 'x'.repeat(301) }, { group: 'constructor' }, { group: ['everyone'] }, { page: 'https://example.test' }, { requestKey: 'x' }]) {
    assert.equal((await call(master, 'POST', '/supervisor/messages', { ...message, ...wrong })).status, 400, JSON.stringify(wrong));
  }
  assert.deepEqual(await notices(), []);

  // ---------- Sent once, to the right players ----------
  const both = await Promise.all([1, 2].map(() => call(master, 'POST', '/supervisor/messages', message)));
  assert.deepEqual(both.map(({ status, body }) => [status, body.players]), [[201, 1], [201, 1]], 'a double tap');
  assert.deepEqual(await notices(), [ana]);
  const [saved] = await run("SELECT title, message, action_url AS url, metadata FROM notifications WHERE event_key LIKE 'master-message:%'");
  assert.deepEqual([saved.title, saved.message, saved.url], ['Please verify', 'Your birthday again.', '/customer/birthday']);

  // The phone: at night it waits, in the morning it comes once.
  const sent = [];
  const send = async (device, note) => { sent.push([device.endpoint.split('/').pop(), note.title, note.body, note.url]); return 'sent'; };
  await run("UPDATE notifications SET read_at = NOW() WHERE event_key NOT LIKE 'master-message:%'");
  await processPush({ now: new Date('2026-12-30T07:00:00Z'), send });
  assert.deepEqual(sent, [], '2 AM Eastern');
  await processPush({ now: new Date('2026-12-30T15:00:00Z'), send });
  await processPush({ now: new Date('2026-12-30T15:01:00Z'), send });
  assert.deepEqual(sent, [['ana', 'Please verify', 'Your birthday again.', '/customer/birthday']]);

  assert.equal((await call(master, 'POST', '/supervisor/messages', { ...message, group: 'everyone', page: '', requestKey: key('b') })).body.players, 3);
  assert.deepEqual(await notices(), [ana, ana, ben, cat], 'not the player who waits for approval, nor the other room');
  assert.equal((await call(master, 'POST', '/supervisor/messages', { ...message, group: 'silver', requestKey: key('c') })).body.code, 'NOBODY');

  await run("UPDATE notifications SET read_at = NOW() WHERE event_key LIKE 'master-message:%' AND recipient_id = ?", [cat]);
  const { sent: history } = (await call(master, 'GET', '/supervisor/messages')).body;
  assert.deepEqual(history.map(({ group, players, opened, page }) => [group, players, opened, page]), [['Everyone', 3, 1, null], ['Must verify birthday again', 1, 0, 'Birthday Rewards']]);

  // A feature that is off takes its groups and pages along.
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'birthday_freeplay', 0)");
  const { groups: left, pages } = (await call(master, 'GET', '/supervisor/messages')).body;
  assert.ok(!left.some((group) => group.key === 'verify_again') && !pages.some((page) => page.key === 'birthday'));
  assert.equal((await call(master, 'POST', '/supervisor/messages', { ...message, requestKey: key('d') })).status, 400);
  await run('DELETE FROM game_room_features');
});

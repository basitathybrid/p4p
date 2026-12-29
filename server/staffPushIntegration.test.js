// End to end on a real database: only runs with STAFF_PUSH_IT=1, NODE_ENV=test and a database
// named *_test that has been migrated. Nothing leaves this computer: `send` only writes down.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.STAFF_PUSH_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Phone notifications for supervisors', { skip: !ready && 'needs STAFF_PUSH_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'staff-push-integration-secret';
  const webPush = require('./webPush');
  const keys = webPush.createKeys();
  Object.assign(process.env, { PUSH_PUBLIC_KEY: keys.publicKey, PUSH_PRIVATE_KEY: keys.privateKey });
  const welcomed = [];
  webPush.send = async (to) => { welcomed.push(to.endpoint.split('/').at(-1)); return 'sent'; };
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp } = require('./signupService');
  const { notifySupervisors } = require('./notificationService');
  const { processPush } = require('./pushNotifications');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['staff_push_subscriptions', 'basic_push_subscriptions', 'push_subscriptions', 'push_log', 'support_messages', 'game_credit_requests']) await db.query(`DELETE FROM ${table}`);
  await db.query("DELETE FROM notifications WHERE recipient_role = 'supervisor'");
  await db.query("INSERT INTO game_rooms (name, room_code, is_active) VALUES ('IT Room Two', '7770002', 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const roomTwo = Number((await one("SELECT id FROM game_rooms WHERE room_code = '7770002'")).id);
  const roomOne = await one('SELECT name, room_code FROM game_rooms WHERE id = 1');
  const staff = async (username, roomId, owner = 0) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', 'IT Staff', ?, 1, 0, ?) ON DUPLICATE KEY UPDATE is_active = 1", [username, `${username}@example.test`, roomId, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [username]);
    return { id, token: signSupervisorToken({ id, username, name: username, gameRoomId: roomId }) };
  };
  const [amy, bob, two, owner] = [await staff('sp-amy', 1), await staff('sp-bob', 1), await staff('sp-two', roomTwo), await staff('sp-owner', 1, 1)];

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const device = (name) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: webPush.createKeys().publicKey, auth: Buffer.alloc(16, 7).toString('base64url') });
  const choices = { off: [], quiet: null, timeZone: 'America/New_York' };
  let sent = [];
  const send = async (to, message) => { sent.push({ to: to.endpoint.split('/').at(-1), ...message }); return to.endpoint.endsWith('gone') ? 'gone' : 'sent'; };
  const round = async (now = new Date()) => { sent = []; await processPush({ now, send }); return sent.sort((a, b) => a.to.localeCompare(b.to)); };
  const who = (list) => list.map(({ to }) => to);

  // ---------- The switch ----------
  const phone = '12125550311';
  assert.equal((await call('GET', '/supervisor/push')).status, 401);
  assert.equal((await call('GET', '/supervisor/push', signCustomerToken(phone, 1))).status, 403, 'not for players');
  assert.equal((await call('GET', '/supervisor/push', amy.token)).body.key, keys.publicKey);
  const amyPhone = device('amy');
  assert.equal((await call('PUT', '/supervisor/push', amy.token, { ...amyPhone, ...choices, off: ['nonsense'] })).status, 400);
  assert.equal((await call('PUT', '/supervisor/push', amy.token, { ...amyPhone, ...choices, endpoint: 'https://127.0.0.1/x' })).status, 400);
  for (const [name, person] of [['amy', amy], ['bob', bob], ['owner', owner], ['two', two]]) assert.equal((await call('PUT', '/supervisor/push', person.token, { ...(name === 'amy' ? amyPhone : device(name)), ...choices })).status, 200);
  assert.deepEqual(welcomed, ['amy', 'bob', 'owner', 'two']);
  assert.deepEqual((await call('POST', '/supervisor/push/check', amy.token, amyPhone)).body, { success: true, on: true, off: [], quiet: null });
  assert.equal((await call('POST', '/supervisor/push/check', bob.token, amyPhone)).body.on, false, 'a colleague on the same device');

  // ---------- A new player: that room's supervisors and the owner, once ----------
  await db.query('DELETE FROM applications WHERE phone = ?', [phone]);
  await db.query('DELETE FROM customers WHERE phone = ?', [phone]);
  const created = await createSignupSession({ roomCode: roomOne.room_code, name: 'Secret Name', phone, email: 'sp@example.test', password: 'TestOnly123', playerMobileId: 'M-SP311' });
  assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  const first = await round();
  assert.deepEqual(who(first), ['amy', 'bob', 'owner']);
  assert.equal(first[0].title, 'New player sign-up');
  assert.equal(first[0].body, 'Tap to open it in Play4Perks.');
  assert.match(first[0].url, /^\/supervisor\/approvals/);
  assert.match(first[2].body, new RegExp(roomOne.name), 'the owner hears which room');
  assert.deepEqual(await round(), [], 'once only');

  // ---------- Claims: not when a colleague answered already; choices are kept ----------
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  const newClaim = async () => {
    const [{ insertId: id }] = await db.query("INSERT INTO game_credit_requests (customer_phone, game_room_id, amount_dollars, points, points_per_dollar, game_name, game_username) VALUES (?, 1, 5, 500, 100, 'Golden Dragon', 'x')", [phone]);
    await notifySupervisors({ gameRoomId: 1, title: 'New game credit request', message: 'Secret Name asked for $5', eventKey: `game-credit:new:${id}`, actionUrl: '/supervisor/game-credit?tab=requests', metadata: { kind: 'game_credit', requestId: id } });
    return id;
  };
  await call('PUT', '/supervisor/push', bob.token, { ...device('bob'), ...choices, off: ['claims'] });
  const answered = await newClaim();
  await db.query("UPDATE game_credit_requests SET status = 'completed' WHERE id = ?", [answered]);
  assert.deepEqual(await round(), [], 'answered before it was sent');
  await newClaim();
  await newClaim();
  const claims = await round();
  assert.deepEqual(who(claims), ['amy', 'owner'], 'bob does not want claims');
  assert.deepEqual([claims[0].title, claims[0].body, claims[0].url], ['2 new things for you', '2 claims', '/supervisor/game-credit?tab=requests']);
  assert.ok(!JSON.stringify(claims).includes('Secret'));
  await notifySupervisors({ gameRoomId: 1, title: 'Daily Mission settings updated', message: 'x', eventKey: 'mission-settings:1', actionUrl: '/supervisor/missions', metadata: {} });
  assert.deepEqual(await round(), [], 'news that needs nothing stays under the bell');

  // ---------- Quiet hours: it waits, and comes after ----------
  await call('PUT', '/supervisor/push', amy.token, { ...amyPhone, ...choices, quiet: { from: 22, to: 7 } });
  await newClaim();
  const night = new Date('2026-12-29T05:00:00Z');
  const morning = new Date('2026-12-29T12:30:00Z');
  assert.deepEqual(who(await round(night)), ['owner']);
  assert.deepEqual(who(await round(morning)), ['amy']);

  // ---------- Chat: once per conversation in 10 minutes, not when it was read ----------
  const say = (seconds, role = 'customer') => db.query('INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id, created_at) VALUES (?, ?, ?, ?, 1, FROM_UNIXTIME(?))', [phone, role, 'Secret Name', 'secret words', seconds]);
  await db.query('UPDATE staff_push_subscriptions SET created_at = NOW() - INTERVAL 3 HOUR');
  const slot = Math.floor(Date.now() / 600000) * 600 - 1200;
  await say(slot + 10);
  assert.deepEqual((await round(morning)).map(({ to, title, body, url }) => [to, title, body, url])[0], ['amy', 'New chat message 💬', 'Tap to open it in Play4Perks.', '/supervisor/chat']);
  await say(slot + 60);
  assert.deepEqual(await round(morning), [], 'the same conversation, a minute later');
  await say(slot + 700);
  assert.equal((await round(morning)).length, 3);
  await db.query('UPDATE support_messages SET read_at = NOW()');
  await say(slot + 710, 'supervisor');
  assert.deepEqual(await round(morning), []);

  // ---------- Another room, a switched-off account, a sign-out, a phone that is gone ----------
  await notifySupervisors({ gameRoomId: roomTwo, title: 'New ID to verify', message: 'x', eventKey: 'birthday-id:1:1', actionUrl: '/supervisor/id-verifications', metadata: {} });
  assert.deepEqual(who(await round(morning)), ['owner', 'two']);
  await db.query('UPDATE supervisors SET is_active = 0 WHERE id = ?', [bob.id]);
  await call('PUT', '/supervisor/push', bob.token, { ...device('bob'), ...choices });
  await call('POST', '/supervisor/push/pause', amy.token, amyPhone);
  await call('PUT', '/supervisor/push', owner.token, { ...device('gone'), ...choices });
  await db.query("UPDATE staff_push_subscriptions SET created_at = NOW() - INTERVAL 1 HOUR WHERE endpoint LIKE '%gone'");
  await notifySupervisors({ gameRoomId: 1, title: 'New ID to verify', message: 'x', eventKey: 'birthday-id:1:2', actionUrl: '/supervisor/id-verifications', metadata: {} });
  assert.ok(!who(await round(morning)).some((name) => ['amy', 'bob', 'two'].includes(name)));
  assert.equal(await one("SELECT id FROM staff_push_subscriptions WHERE endpoint LIKE '%gone'"), undefined);
  assert.equal((await call('POST', '/supervisor/push/check', amy.token, amyPhone)).body.on, true, 'signed in again');

  // ---------- A browser that a player uses too keeps its address ----------
  await call('PUT', '/push', signCustomerToken(phone, 1), { ...amyPhone, promos: true });
  assert.equal((await call('POST', '/supervisor/push/off', amy.token, amyPhone)).body.keep, true);
  assert.equal((await call('POST', '/push/off', signCustomerToken(phone, 1), amyPhone)).body.keep, false);

  // ---------- Basic users, also messenger-only: their own room's chat, nothing else ----------
  await db.query('DELETE FROM staff_push_subscriptions');
  const basic = async (username, roomId, messengerOnly = 0) => {
    await db.query("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', 'IT Basic', ?, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1", [username, `${username}@example.test`, roomId, messengerOnly]);
    const { id } = await one('SELECT id FROM basic_users WHERE username = ?', [username]);
    return { id, token: signBasicUserToken({ id, username, name: username, gameRoomId: roomId }) };
  };
  const [ann, van, far] = [await basic('sp-ann', 1), await basic('sp-van', 1, 1), await basic('sp-far', roomTwo)];
  assert.equal((await call('GET', '/basic/push', amy.token)).status, 403);
  assert.equal((await call('GET', '/supervisor/push', ann.token)).status, 403);
  assert.equal((await call('GET', '/basic/push', van.token)).body.key, keys.publicKey, 'messenger-only too');
  for (const [name, person] of [['ann', ann], ['van', van], ['far', far]]) assert.equal((await call('PUT', '/basic/push', person.token, { ...device(name), ...choices })).status, 200);
  assert.equal((await call('POST', '/basic/push/check', van.token, device('van'))).body.on, true);
  assert.equal((await call('POST', '/basic/push/check', ann.token, device('van'))).body.on, false, 'a colleague on the same device');
  await db.query('UPDATE basic_push_subscriptions SET created_at = NOW() - INTERVAL 3 HOUR');
  await db.query("UPDATE notifications SET read_at = NOW() WHERE recipient_role = 'supervisor'");
  await newClaim();
  assert.deepEqual(await round(morning), [], 'claims are for supervisors');
  await db.query('DELETE FROM support_messages');
  await call('PUT', '/supervisor/push', amy.token, { ...device('amy2'), ...choices, off: ['claims'] });
  await db.query('UPDATE staff_push_subscriptions SET created_at = NOW() - INTERVAL 3 HOUR');
  await say(slot + 20);
  const chat = await round(morning);
  assert.deepEqual(chat.map(({ to, title, url }) => [to, title, url]), [['amy2', 'New chat message 💬', '/supervisor/chat'], ['ann', 'New chat message 💬', '/basic-user/chat'], ['van', 'New chat message 💬', '/basic-user/chat']]);
  assert.ok(!JSON.stringify(chat).toLowerCase().includes('secret'));
  assert.deepEqual(await round(morning), [], 'once only');
  await call('POST', '/basic/push/pause', van.token, device('van'));
  await db.query('UPDATE basic_users SET is_active = 0 WHERE id = ?', [ann.id]);
  await say(slot + 700);
  assert.deepEqual(who(await round(morning)), ['amy2'], 'signed out, or switched off');
  await call('PUT', '/basic/push', far.token, { ...device('amy2'), ...choices });
  assert.equal((await call('POST', '/supervisor/push/off', amy.token, device('amy2'))).body.keep, true);
  assert.equal((await call('POST', '/basic/push/off', far.token, device('amy2'))).body.keep, false);
});

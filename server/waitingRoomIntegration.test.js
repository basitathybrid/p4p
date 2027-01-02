// End to end on a real database: only runs with WAITING_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.WAITING_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A player waiting for approval can message the staff and use nothing else', { skip: !ready && 'needs WAITING_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'waiting-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const phone = '12125550821';
  const clean = async () => {
    for (const [table, column] of [['support_messages', 'customer_phone'], ['game_account_requests', 'customer_phone'], ['customer_login_days', 'phone'], ['customer_usage', 'phone'], ['applications', 'phone'], ['customers', 'phone']]) await run(`DELETE FROM ${table} WHERE ${column} = ?`, [phone]);
    await run('DELETE FROM notifications WHERE event_key LIKE ?', [`%player-details:%${phone}%`]);
  };
  await clean();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (78, 'Waiting Room', '7878787'), (79, 'Third Room', '7979797') ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1");
  await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
  for (const [room, status] of [[1, 'approved'], [78, 'pending_review']]) {
    await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, ?, 'it', 'Wendy Waits', 'w@example.test', 'W-1', ?, NOW())", [phone, room, status]);
  }
  const staff = async (room) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', 'Staff', ?, 1) ON DUPLICATE KEY UPDATE is_active = 1", [`it-wait-${room}`, `w${room}@example.test`, room]);
    const [row] = await run('SELECT id FROM supervisors WHERE username = ?', [`it-wait-${room}`]);
    return signSupervisorToken({ id: row.id, username: `it-wait-${room}`, name: 'Staff', gameRoomId: room });
  };
  const [ownStaff, otherStaff] = [await staff(78), await staff(79)];
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const [waiting, member] = [signCustomerToken(phone, 78), signCustomerToken(phone, 1)];

  // Closed, whatever the address looks like.
  const closed = [
    ['GET', '/customer/missions'], ['GET', '/customer/profile'], ['PUT', '/customer/profile'], ['GET', '/customer/transactions'], ['GET', '/customer/profile-picture'],
    ['GET', '/notifications'], ['GET', '/game-credit/me'], ['GET', '/game-credit/config'], ['POST', '/game-credit/me/requests'], ['GET', '/cashback/me'], ['GET', '/spin/me'],
    ['GET', '/promos/me'], ['GET', '/referrals/me'], ['GET', '/birthday/me'], ['GET', '/banners'], ['GET', '/games/order'], ['GET', '/feed/posts'], ['GET', '/lounge/games/golden-dragon/messages'],
    ['GET', '/Customer/Missions?x=/api/support'], ['GET', '/tier-thresholds'], ['POST', '/auth/change-password'],
  ];
  // A new room starts with some features off, which would answer before the sign-in check.
  await run("REPLACE INTO game_room_features (game_room_id, feature_key, enabled) SELECT 78, k.feature_key, 1 FROM (SELECT 'daily_missions' AS feature_key UNION SELECT 'birthday_freeplay' UNION SELECT 'referrals' UNION SELECT 'promos' UNION SELECT 'daily_spin' UNION SELECT 'cashback') k");
  for (const [method, path] of closed) {
    const answer = await call(method, path, waiting, method === 'GET' ? undefined : {});
    assert.deepEqual([path, answer.status, answer.body?.code], [path, 403, 'NOT_APPROVED']);
  }

  // Open: that they are waiting, and their other rooms.
  assert.deepEqual((await call('GET', '/auth/session', waiting)).body, { success: true, role: 'customer', waiting: true });
  assert.deepEqual((await call('GET', '/auth/session', member)).body, { success: true, role: 'customer' });
  const session = (await call('GET', '/customer/session', waiting)).body;
  assert.equal(session.status, 'pending_review');
  assert.equal(session.gameRooms.length, 2);
  for (const key of ['summary', 'transactions', 'pointsBalance', 'usage']) assert.equal(key in session, false, key);
  assert.equal((await call('GET', '/customer/missions', member)).status, 200, 'their approved room is untouched');
  assert.equal((await call('POST', '/customer/game-rooms/1/switch', waiting)).status, 200);

  // The chat: with the staff of that room only.
  assert.equal((await call('POST', '/support/conversations/me/messages', waiting, { message: 'When will I be approved?' })).status, 201);
  const inbox = (await call('GET', '/support/conversations', ownStaff)).body.conversations;
  assert.deepEqual(inbox.map((item) => [item.phone, item.name, item.isWaiting]), [[phone, 'Wendy Waits', true]]);
  assert.equal((await call('GET', '/support/unread', ownStaff)).body.unreadCount, 1);
  assert.equal((await call('GET', '/support/conversations', otherStaff)).body.conversations.length, 0);
  assert.equal((await call('POST', `/support/conversations/${phone}/messages`, otherStaff, { message: 'no' })).status, 404);
  assert.equal((await call('POST', `/support/conversations/${phone}/messages`, ownStaff, { message: 'Today' })).status, 201);
  const talk = (await call('GET', '/support/conversations/me/messages', waiting)).body.messages;
  assert.deepEqual(talk.map((message) => message.body), ['When will I be approved?', 'Today']);
  assert.equal((await call('GET', '/support/conversations/me/messages', member)).body.messages.length, 0);

  // Verify your account: checked, saved in this room only, and that room's staff hear about it once.
  const details = { name: 'Wendy  Waits-Moore', email: 'wendy@example.test', playerMobileId: 'm 665 778 889' };
  const send = (change, token = waiting) => call('PUT', '/customer/details', token, { ...details, ...change });
  const [[code]] = [await run('SELECT room_code FROM game_rooms WHERE id = 78')];
  for (const [change, field] of [[{ name: 'W4ndy' }, 'name'], [{ email: 'wendy' }, 'email'], [{ playerMobileId: ' ' }, 'playerMobileId'], [{ playerMobileId: 'M-665' }, 'playerMobileId'], [{ playerMobileId: phone }, 'playerMobileId'], [{ playerMobileId: code.room_code }, 'playerMobileId']]) {
    const answer = await send(change);
    assert.deepEqual([answer.status, answer.body.field], [400, field]);
  }
  assert.equal(session.application.detailsSentAt, null);
  const sentDetails = (await send({ status: 'approved', playerId: '1234567', phone: '+15550000000' })).body.application;
  assert.deepEqual([sentDetails.name, sentDetails.email, sentDetails.playerMobileId, sentDetails.phone, sentDetails.playerId, sentDetails.status], ['Wendy Waits-Moore', 'wendy@example.test', 'M-665-778-889', phone, null, 'pending_review']);
  assert.ok(sentDetails.detailsSentAt);
  assert.equal((await send({ playerMobileId: 'Wendy!' })).body.application.playerMobileId, 'Wendy!');
  assert.equal((await send({}, member)).body.code, 'NOT_WAITING', 'an approved player cannot change them here');
  const rows = await run('SELECT game_room_id AS room, name, player_mobile_id AS mobileId FROM applications WHERE phone = ? ORDER BY game_room_id', [phone]);
  assert.deepEqual(rows.map((row) => ({ ...row })), [{ room: 1, name: 'Wendy Waits', mobileId: 'W-1' }, { room: 78, name: 'Wendy Waits-Moore', mobileId: 'Wendy!' }]);
  const heard = await run("SELECT recipient_id, game_room_id AS room, COUNT(*) AS total FROM notifications WHERE event_key LIKE ? GROUP BY recipient_id, game_room_id", [`%player-details:78:${phone}%`]);
  assert.ok(heard.length > 0 && heard.every((row) => Number(row.room) === 78 && Number(row.total) === 1));

  // A game account request reaches that room's staff only, and the answer reaches the player.
  const ask = (token) => call('POST', '/game-accounts/me/requests', token, { game: 'Golden Dragon', accountType: 'new', fullName: 'Wendy Waits', email: 'w@example.test', phone });
  const asked = await ask(waiting);
  assert.equal(asked.status, 201);
  assert.equal((await ask(waiting)).body.code, 'ALREADY_WAITING');
  const requests = async (token) => (await call('GET', '/game-accounts/requests', token)).body.requests;
  assert.deepEqual((await requests(ownStaff)).map((item) => [item.id, item.player.isWaiting]), [[asked.body.request.id, true]]);
  assert.equal((await requests(otherStaff)).length, 0);
  const told = await run("SELECT DISTINCT game_room_id AS room FROM notifications WHERE event_key LIKE ?", [`%game-account:new:${asked.body.request.id}%`]);
  assert.deepEqual(told.map((row) => row.room), [78]);
  const finish = (token) => call('POST', `/game-accounts/requests/${asked.body.request.id}/complete`, token, { mobileId: 'M-1', password: 'pw' });
  assert.equal((await finish(otherStaff)).status, 404);
  assert.equal((await finish(ownStaff)).status, 200);
  assert.deepEqual((await call('GET', '/game-accounts/me', waiting)).body.requests.map((item) => [item.status, item.mobileId]), [['completed', 'M-1']]);
  assert.equal((await call('GET', `/game-accounts/me/requests/${asked.body.request.id}/password`, waiting)).body.password, 'pw');
  assert.equal((await call('GET', '/game-accounts/me', member)).body.requests.length, 0);

  // Approved: everything opens and the conversation stays.
  await run("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = 78", [phone]);
  assert.equal((await call('GET', '/customer/missions', waiting)).status, 200);
  assert.equal((await call('GET', '/support/conversations/me/messages', waiting)).body.messages.length, 2);
  assert.equal((await call('GET', '/support/conversations', ownStaff)).body.conversations[0].isWaiting, false);
  // Turned down: the chat closes for both.
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ? AND game_room_id = 78", [phone]);
  assert.equal((await call('POST', '/support/conversations/me/messages', waiting, { message: 'hello?' })).status, 401);
  assert.equal((await call('GET', '/support/conversations', ownStaff)).body.conversations.length, 0);
});

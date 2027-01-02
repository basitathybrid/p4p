// End to end on a real database: only runs with ACCOUNTS_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.ACCOUNTS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Game account requests, from the player\'s form to the staff\'s answer', { skip: !ready && 'needs ACCOUNTS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'accounts-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['game_account_requests', 'notifications', 'game_room_features']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', 'OTHER77') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const supervisor = async (name, room) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', ?, ?, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    return signSupervisorToken({ id: (await one('SELECT id FROM supervisors WHERE username = ?', [name])).id, username: name, name, gameRoomId: room });
  };
  const staff = await supervisor('it-accounts', 1);
  const otherStaff = await supervisor('it-accounts-other', 77);
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  await resetSignupState();
  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const phones = ['12125550601', '12125550602'];
  for (const phone of phones) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode, name: 'Account Player', phone, email: `a${phone}@example.test`, password: 'TestOnly123', playerMobileId: `A-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  }
  await db.query("UPDATE applications SET status = IF(phone = ?, 'approved', 'pending_review') WHERE phone IN (?)", [phones[0], phones]);
  const [player, waitingPlayer] = phones.map((phone) => signCustomerToken(phone, 1));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/game-accounts${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const good = { game: 'Golden Dragon', accountType: 'new', fullName: 'Ava  Test', email: 'ava@example.test', phone: '+1 (212) 555-0601' };
  const ask = (changes, token = player) => call('POST', '/me/requests', token, { ...good, ...changes });

  // The form starts with what we know, and wrong answers are refused.
  const me = (await call('GET', '/me', player)).body;
  assert.deepEqual([me.games, me.contact.email], [['Golden Dragon', 'Magic City', 'Ultrathunder', 'Dragon Fury', '4 King Poker'], `a${phones[0]}@example.test`]);
  for (const wrong of [{ game: 'Nope' }, { game: 'Other', otherGame: 'Juwa' }, { accountType: '' }, { fullName: ' ' }, { email: 'ava@' }, { phone: '555' }, { phone: 'call me 2125550601' }]) {
    assert.equal((await ask(wrong)).status, 400, JSON.stringify(wrong));
  }
  assert.equal((await call('GET', '/me', null)).status, 401);

  // The weekend nights: closed on the server too, for game accounts and for game credit, only where it is switched on.
  const requestHours = require('./requestHours');
  const openNow = requestHours.now;
  const credit = async () => (await call('POST', '/../game-credit/me/requests', player, { amount: 5, game: 'Golden Dragon', gameUsername: 'Ava-77' })).body.code;
  requestHours.now = () => new Date('2027-01-02T04:30:00Z'); // Friday 11:30 PM Eastern
  assert.equal((await call('GET', '/me', player)).body.hours, null);
  assert.notEqual(await credit(), 'REQUESTS_CLOSED');
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'weekend_away', 1)");
  const shut = await ask({});
  assert.deepEqual([shut.status, shut.body.code, shut.body.hours.until], [403, 'REQUESTS_CLOSED', '2027-01-02T10:00:00-05:00']);
  assert.match(shut.body.message, /from 10 PM to 10 AM on Fridays and Saturdays/);
  assert.equal((await call('GET', '/me', player)).body.hours.message, shut.body.message);
  assert.equal(await credit(), 'REQUESTS_CLOSED');
  requestHours.now = () => new Date('2027-01-03T15:00:00Z'); // Sunday 10 AM
  assert.notEqual(await credit(), 'REQUESTS_CLOSED');
  requestHours.now = openNow;
  // A player still waiting for approval may ask too (waitingRoomIntegration); one turned down may not.
  await db.query("UPDATE applications SET status = 'rejected' WHERE phone = ?", [phones[1]]);
  assert.equal((await ask({}, waitingPlayer)).status, 401);
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [phones[1]]);
  assert.equal((await one('SELECT COUNT(*) AS n FROM game_account_requests')).n, 0);

  // Three quick taps send one request, and the staff hear about it once.
  const taps = await Promise.all([ask({}), ask({}), ask({})]);
  assert.deepEqual(taps.map((tap) => tap.status).sort(), [201, 409, 409]);
  const { request } = taps.find((tap) => tap.status === 201).body;
  const bell = await one("SELECT COUNT(*) AS n, MIN(title) AS title, MIN(message) AS message, MIN(action_url) AS url FROM notifications WHERE recipient_role = 'supervisor' AND event_key = ? AND game_room_id = 1 AND recipient_id = ?", [`game-account:new:${request.id}`, String((await one("SELECT id FROM supervisors WHERE username = 'it-accounts'")).id)]);
  assert.deepEqual({ ...bell }, { n: 1, title: 'New game account request', message: 'Account Player asked for a new Golden Dragon account.', url: '/supervisor/game-accounts?room=1' });

  // One waiting request for each game.
  assert.equal((await ask({ accountType: 'existing' })).body.code, 'ALREADY_WAITING');
  for (const game of ['Magic City', 'Ultrathunder', 'Dragon Fury', '4 King Poker']) assert.equal((await ask({ game, accountType: 'existing' })).status, 201);

  const login = { mobileId: 'M-120-777-872', password: 'Dr@gon 55' };
  // Only this room's supervisors see and answer them.
  assert.equal((await call('GET', '/requests', player)).status, 403);
  assert.deepEqual((await call('GET', '/requests', otherStaff)).body.requests, []);
  assert.equal((await call('POST', `/requests/${request.id}/complete`, otherStaff, login)).status, 404);
  const list = (await call('GET', '/requests', staff)).body;
  assert.deepEqual([list.requests.length, list.counts.pending, list.requests[0].fullName, list.requests[0].player.name], [5, 5, 'Ava Test', 'Account Player']);
  assert.equal((await call('GET', '/summary', staff)).body.waiting, 5);

  // Approving needs the login.
  for (const wrong of [{}, { mobileId: 'M-1' }, { mobileId: 'M-1', password: ' ' }, { ...login, mobileId: 'x'.repeat(65) }]) {
    assert.equal((await call('POST', `/requests/${request.id}/complete`, staff, wrong)).status, 400);
  }
  assert.equal((await call('GET', `/me/requests/${request.id}/password`, player)).status, 404);

  assert.deepEqual((await call('GET', '/me/logins', player)).body.logins, []);

  // Approved, or rejected with a reason: each only once.
  assert.equal((await call('POST', `/requests/${request.id}/complete`, staff, { ...login, message: 'Have fun!' })).body.request.status, 'completed');
  assert.equal((await call('POST', `/requests/${request.id}/reject`, staff, { message: 'Too late' })).status, 409);
  const second = list.requests[1].id;
  assert.equal((await call('POST', `/requests/${second}/reject`, staff, { message: '' })).status, 400);
  assert.equal((await call('POST', `/requests/${second}/reject`, staff, { message: 'Account not found' })).status, 200);
  const [told] = await db.query("SELECT title, message FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND event_key LIKE 'game-account:%' ORDER BY id", [phones[0]]);
  assert.equal(told.length, 2);
  assert.match(told[0].message, /^Your Golden Dragon account is set up\. Open it to see your Mobile ID and password\. Have fun!$/);
  assert.match(told[1].message, /not approved: Account not found$/);
  assert.deepEqual((await call('GET', '/requests?status=all', staff)).body.counts, { all: 5, pending: 3, completed: 1, rejected: 1 });

  // The player, and nobody else, can open the password. It is nowhere else, not even unlocked in the database.
  const password = (token, id = request.id) => call('GET', `/me/requests/${id}/password`, token);
  assert.deepEqual((await password(player)).body, { success: true, password: login.password });
  assert.equal((await password(waitingPlayer)).status, 404);
  assert.equal((await password(staff)).status, 403);
  assert.deepEqual((await call('GET', '/me/logins', waitingPlayer)).body.logins, []);
  assert.equal((await password(player, second)).status, 404);
  assert.deepEqual((await call('GET', '/me/logins', player)).body.logins.map((item) => [item.game, item.mobileId]), [['Golden Dragon', login.mobileId]]);
  const everywhere = JSON.stringify([
    (await call('GET', '/me/logins', player)).body, (await call('GET', '/requests?status=all', staff)).body,
    (await db.query('SELECT * FROM notifications'))[0], (await db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 50'))[0],
  ]);
  assert.equal(everywhere.includes(login.password), false);
  assert.equal((await one('SELECT login_password FROM game_account_requests WHERE id = ?', [request.id])).login_password.includes(login.password), false);

  // Sent again after a change, only for an approved request of this room.
  const again = { mobileId: 'M-1', password: 'New-1' };
  assert.equal((await call('POST', `/requests/${request.id}/login`, otherStaff, again)).status, 404);
  assert.equal((await call('POST', `/requests/${second}/login`, staff, again)).status, 404);
  assert.equal((await call('POST', `/requests/${request.id}/login`, staff, again)).body.request.mobileId, 'M-1');
  assert.equal((await password(player)).body.password, 'New-1');
  assert.equal((await ask({})).status, 201);
});

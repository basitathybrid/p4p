// End to end on a real database: only runs with INACTIVE_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'inactive-secret';

const ready = process.env.INACTIVE_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The grandmaster removes, adds and bans players', { skip: !ready && 'needs INACTIVE_IT=1 and a *_test database' }, async (t) => {
  const bcrypt = require('bcryptjs');
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { getPointsSummary } = require('./gameCredit');
  const { createSignupSession, joinGameRoom, verifySignupOtp } = require('./signupService');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const PHONES = ['12125550641', '12125550642', '12125550643', '12125550644'];
  const [ann, ben, cat, nobody] = PHONES;
  const clean = async () => {
    await run('DELETE FROM game_credit_requests WHERE customer_phone IN (?)', [PHONES]);
    for (const table of ['manual_points', 'customer_usage', 'bonus_unlocks', 'player_room_exits', 'account_clocks', 'signup_sessions', 'banned_phones', 'applications', 'customers']) await run('DELETE FROM ?? WHERE phone IN (?)', [table, PHONES]);
    await run('DELETE FROM player_phone_changes WHERE old_phone IN (?) OR new_phone IN (?)', [PHONES, PHONES]);
    await run("DELETE FROM supervisors WHERE username LIKE 'inactive-it-%'");
  };
  await clean();
  await run("INSERT INTO game_rooms (id, room_code, name) VALUES (97, '7000697', 'Quiet Room'), (98, '7000698', 'Busy Room') ON DUPLICATE KEY UPDATE is_active = 1");
  await run("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (97, 1, '2026-01-01', 'it') ON DUPLICATE KEY UPDATE enabled = 1");
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (97, 'disable_inactive', 1), (97, 'game_credit', 1) ON DUPLICATE KEY UPDATE enabled = 1");
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await run('DELETE FROM game_room_payfe_rewards WHERE game_room_id = 97');
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const staff = async (name, columns) => signSupervisorToken({ id: (await run('INSERT INTO supervisors SET ?', [{ full_name: name, username: `inactive-it-${name}`, email: `${name}@inactive.test`, password_hash: 'x', is_active: 1, game_room_id: 97, ...columns }])).insertId, username: name, name, gameRoomId: 97 });
  const owner = await staff('owner', { is_platform_owner: 1 });
  const master = await staff('master', { is_master: 1 });
  const hash = await bcrypt.hash('right-password', 4);
  const member = async (phone, room, days, name) => {
    await run('INSERT IGNORE INTO customers (phone, password_hash) VALUES (?, ?)', [phone, hash]);
    await run(`INSERT INTO applications SET ?, submitted_at = NOW() - INTERVAL ${days} DAY, signed_up_at_utc = UTC_TIMESTAMP() - INTERVAL ${days} DAY`, [{ phone, game_room_id: room, profile_id: 'p', name, email: 'a@example.test', status: 'approved', player_id: 1112223, player_mobile_id: `M-${phone.slice(-3)}` }]);
    await run('INSERT INTO customer_usage (phone, game_room_id) VALUES (?, ?)', [phone, room]);
  };
  await member(ann, 97, 60, 'Ann Quiet'); await member(ann, 98, 60, 'Ann Quiet');
  await member(ben, 97, 3, 'Ben Busy');
  await member(cat, 97, 60, 'Cat Quiet');
  await run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (97, ?, 700, '', 'it', UUID())", [ann]);
  const points = async (phone, room) => (await getPointsSummary(phone, room)).available;
  const base = '/supervisor/inactive-accounts';
  const list = async () => (await call('GET', base, owner)).body;
  const states = (players, phone) => players.find((player) => player.phone === phone)?.rooms.map((room) => `${room.id}:${room.state}`);
  const act = (phone, room, action, token = owner) => call('POST', `${base}/${phone}/rooms/${room}/${action}`, token);
  const ban = (phone, body = {}, token = owner) => call('POST', `${base}/${phone}/ban`, token, body);
  const unban = (phone, token = owner) => call('POST', `${base}/${phone}/unban`, token);
  const login = (phone, password = 'right-password') => call('POST', '/auth/login', null, { phone, username: phone, identifier: phone, password, portal: 'customer' });

  // ---------- Only the grandmaster ----------
  for (const [token, status] of [[master, 403], [signCustomerToken(ben, 97), 403], [null, 401]]) {
    for (const answer of [await call('GET', base, token), await call('POST', `${base}/search`, token, { text: 'Ann' }), await act(ann, 97, 'remove', token), await ban(ann, {}, token), await unban(ann, token), await call('GET', `${base}/${ann}/ban`, token)]) assert.equal(answer.status, status);
  }

  // ---------- The list and the search ----------
  let { players } = await list();
  assert.deepEqual([states(players, ann), states(players, ben), states(players, cat)], [['97:inactive', '98:active'], undefined, ['97:inactive']]);
  const found = async (text) => (await call('POST', `${base}/search`, owner, { text })).body.players.map((player) => player.name);
  assert.deepEqual([await found('ben bu'), await found('M-643'), await found('(212) 555-0641'), await found('%%%'), await found('a')], [['Ben Busy'], ['Cat Quiet'], ['Ann Quiet'], [], []]);

  // ---------- Out of a game room and back ----------
  assert.equal((await act(ben, 97, 'remove')).body.code, 'NOT_INACTIVE');
  const held = (await run("INSERT INTO game_credit_requests (customer_phone, amount_dollars, points, points_per_dollar, game_name, game_username, game_room_id) VALUES (?, 5, 500, 100, 'Golden Dragon', 'M', 97)", [ann])).insertId;
  assert.equal((await act(ann, 97, 'remove')).body.code, 'CLAIM_WAITING');
  await run("UPDATE game_credit_requests SET status = 'cancelled' WHERE id = ?", [held]);
  const away = await Promise.all([1, 2, 3].map(() => act(ann, 97, 'remove')));
  assert.deepEqual(away.map((answer) => answer.status), [200, 200, 200]);
  assert.deepEqual(states([away[0].body.player], ann), ['97:removed', '98:active']);
  assert.equal((await call('GET', '/customer/session', signCustomerToken(ann, 97))).body.code, 'NOT_A_MEMBER');
  assert.equal((await call('GET', '/customer/session', signCustomerToken(ann, 98))).status, 200, 'the other game room stays open');
  assert.equal((await act(ann, 97, 'back')).status, 200);
  assert.deepEqual([states((await list()).players, ann), await points(ann, 97)], [['97:inactive', '98:active'], 700], 'the points are still there, and being put back gives no new 30 days');
  assert.equal((await act(ann, 97, 'open')).body.player.rooms[0].state, 'active');
  // Somebody who left by themselves is not put back: only they can ask.
  await run("UPDATE applications SET status = 'rejected', left_at = NOW() WHERE phone = ? AND game_room_id = 98", [ann]);
  assert.equal((await act(ann, 98, 'back')).body.code, 'NOT_REMOVED');

  // ---------- A game room by hand: nothing moves ----------
  const add = (phone, roomId, more = {}) => call('POST', `/supervisor/room-assign/${phone}`, owner, { roomId, keep: true, ...more });
  assert.equal((await add(ann, 98, { mobileId: 'ann', playerId: '66' })).status, 200);
  assert.equal((await add(ben, 98)).body.code, 'VALIDATION_ERROR');
  assert.equal((await add(ben, 98, { mobileId: 'ben', playerId: '77' })).status, 200);
  assert.equal((await add(ben, 98, { mobileId: 'ben', playerId: '77' })).body.code, 'ALREADY_MEMBER');
  assert.deepEqual([await points(ann, 97), await points(ann, 98), states((await list()).players, ben)], [700, 0, ['97:active', '98:active']]);
  assert.equal((await call('GET', '/customer/session', signCustomerToken(ben, 98))).status, 200);

  // ---------- Banned everywhere, at once ----------
  await run("INSERT INTO game_credit_requests (customer_phone, amount_dollars, points, points_per_dollar, game_name, game_username, game_room_id) VALUES (?, 5, 500, 100, 'Golden Dragon', 'M', 97)", [ann]);
  assert.equal((await login(ann)).status, 200);
  const banned = await Promise.all([ban(ann, { reason: 'Cheating' }), ban(ann, { reason: 'Cheating' })]);
  assert.deepEqual(banned.map((answer) => answer.status), [200, 200]);
  for (const room of [97, 98]) {
    const answer = await call('GET', '/customer/session', signCustomerToken(ann, room));
    assert.deepEqual([answer.status, answer.body.code], [401, 'PHONE_BANNED']);
  }
  assert.deepEqual([(await login(ann)).body.code, (await login(ann, 'wrong-password')).body.code], ['PHONE_BANNED', 'INVALID_CREDENTIALS']);
  assert.deepEqual((await run('SELECT status FROM game_credit_requests WHERE customer_phone = ? ORDER BY id', [ann])).map((row) => row.status), ['cancelled', 'rejected']);
  const form = (phone) => ({ phone, name: 'New Person', email: 'n@example.test', password: 'right-password', roomCode: '7000698', playerMobileId: 'x', playerId: '12' });
  assert.equal((await createSignupSession(form(ann))).code, 'PHONE_BANNED');
  assert.equal((await joinGameRoom(ann, { roomCode: '7000698' }, 97)).code, 'PHONE_BANNED');
  assert.deepEqual([(await add(ann, 98, { mobileId: 'a', playerId: '1' })).body.code, (await act(ann, 97, 'back')).body.code], ['PHONE_BANNED', 'PHONE_BANNED']);
  const change = (from, to) => call('PUT', `/supervisor/players/${from}/number`, master, { newPhone: to });
  const entry = (await list()).banned.find((row) => row.phone === ann);
  assert.deepEqual([entry.name, entry.reason, entry.by, entry.rooms], ['Ann Quiet', 'Cheating', 'owner', 2]);
  assert.equal((await call('GET', `${base}/${ann}/ban`, owner)).body.banned, true);

  // Deleting the account does not end the ban.
  await ban(cat);
  assert.equal((await call('DELETE', `/supervisor/players/${cat}`, master)).status, 200);
  assert.equal((await createSignupSession(form(cat))).code, 'PHONE_BANNED');

  // A number without an account, also in the middle of signing up.
  assert.equal((await createSignupSession(form(nobody))).success, true);
  assert.equal((await ban(nobody)).status, 200);
  assert.equal((await verifySignupOtp(nobody, '000000', true)).code, 'NO_SESSION');
  assert.equal((await createSignupSession(form(nobody))).code, 'PHONE_BANNED');
  assert.equal((await ban('12345')).body.code, 'INVALID_PHONE');
  // Nobody can change their number to a banned one.
  const moved = await change(ben, nobody);
  assert.notEqual(moved.status, 200, JSON.stringify(moved.body));
  assert.equal((await run('SELECT COUNT(*) AS total FROM applications WHERE phone = ?', [nobody]))[0].total, 0);

  // ---------- Lifted: everything as before ----------
  assert.deepEqual([(await unban(ann)).status, (await unban(ann)).status, (await unban(nobody)).status], [200, 200, 200]);
  assert.deepEqual([states((await list()).players, ann), await points(ann, 97), (await login(ann)).status], [['97:active', '98:active'], 700, 200]);
  assert.equal((await createSignupSession(form(nobody))).success, true);
});

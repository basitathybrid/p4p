// End to end on a real database: only runs with ROOM_OWNER_IT=1, NODE_ENV=test and a database
// named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.ROOM_OWNER_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The platform owner opens, freezes and deletes rooms, and a master chooses their own password', { skip: !ready && 'needs ROOM_OWNER_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'room-owner-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { eraseDueRooms } = require('./roomOwner');
  const { applyPayfeRewards } = require('./payfeRewards');
  const { importTransactions } = require('./transactionService');
  const bcrypt = require('bcryptjs');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const count = async (table, where, params) => Number((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params)).n);
  const code = String(4000000 + Math.floor(Math.random() * 999999));
  const boss = `boss${code}`;

  await db.query('UPDATE supervisors SET is_platform_owner = 0');
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES ('it-owner', 'it-owner@example.test', 'x', 'IT Owner', 1, 1, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1, is_platform_owner = 1");
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES ('it-other', 'it-other@example.test', 'x', 'IT Other', 1, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const token = async (username) => signSupervisorToken({ id: (await one('SELECT id FROM supervisors WHERE username = ?', [username])).id, username, name: username, gameRoomId: 1 });
  const [owner, other] = [await token('it-owner'), await token('it-other')];

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (method, path, auth, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(auth && { Authorization: `Bearer ${auth}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const act = (id, action, body, auth = owner) => call('POST', `/supervisor/game-rooms/${id}/${action}`, auth, body);

  // ---------- A new room: what gives points is off, and the link sets the password ----------
  const created = await call('POST', '/features/rooms', owner, { name: 'IT Room', roomCode: code, masterName: 'IT Boss', masterUsername: boss, masterEmail: `${boss}@example.test` });
  assert.equal(created.status, 201);
  const { id: roomId, features } = created.body.room;
  assert.deepEqual(Object.keys(features).filter((key) => features[key]).sort(), ['community_feed', 'disable_inactive', 'game_accounts', 'game_credit', 'game_lounge', 'support_chat']);
  assert.equal(Number((await one('SELECT points_per_dollar AS p FROM game_credit_settings WHERE game_room_id = ?', [roomId])).p), 100);

  const first = created.body.passwordToken;
  assert.deepEqual((await call('POST', '/auth/set-password/check', null, { token: first })).body, { success: true, name: 'IT Boss', username: boss, gameRoom: 'IT Room' });
  const second = (await act(roomId, 'password-link')).body.passwordToken;
  assert.equal((await call('POST', '/auth/set-password/check', null, { token: first })).status, 404, 'a new link replaces the last');
  assert.equal((await call('POST', '/auth/set-password', null, { token: second, password: 'short' })).status, 400);
  assert.equal((await call('POST', '/auth/set-password', null, { token: second, password: 'ItPassword-1' })).status, 200);
  assert.equal((await call('POST', '/auth/set-password', null, { token: second, password: 'ItPassword-2' })).status, 404, 'works once');
  assert.ok(await bcrypt.compare('ItPassword-1', (await one('SELECT password_hash AS h FROM supervisors WHERE username = ?', [boss])).h));
  const late = (await act(roomId, 'password-link')).body.passwordToken;
  await db.query('UPDATE staff_password_links SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE');
  assert.equal((await call('POST', '/auth/set-password', null, { token: late, password: 'ItPassword-3' })).status, 404, 'too old');
  assert.equal((await act(1, 'password-link')).status, 409 - (await one('SELECT 1 AS x FROM supervisors WHERE game_room_id = 1 AND is_master = 1 AND is_platform_owner = 0 LIMIT 1') ? 209 : 0));
  const signIn = () => call('POST', '/auth/login', null, { identifier: boss, password: 'ItPassword-1', portal: 'supervisor' });
  const bossToken = (await signIn()).body.token;
  assert.ok(bossToken);

  // ---------- Only the owner ----------
  for (const [action, body] of [['switch'], ['freeze'], ['unfreeze'], ['delete', { roomCode: code }], ['keep'], ['password-link']]) {
    assert.equal((await act(roomId, action, body, other)).status, 403, action);
    assert.equal((await act(roomId, action, body, bossToken)).status, 403, action);
  }
  assert.equal((await call('GET', '/supervisor/game-rooms', other)).status, 403);

  // ---------- Opening the room ----------
  const inRoom = (await act(roomId, 'switch')).body.token;
  assert.equal((await call('GET', '/supervisor/game-rooms', inRoom)).body.gameRoomId, roomId);
  const staff = (await call('GET', '/staff', inRoom)).body.staff;
  assert.deepEqual(staff.map((person) => person.username), [boss]);
  assert.equal((await call('GET', '/banners/manage', inRoom)).status, 200);
  assert.equal((await call('GET', '/feed/manage/pending', inRoom)).status, 200);
  assert.equal((await act(999999, 'switch')).status, 404);
  // A sign-in of ordinary staff that names another room opens nothing.
  const forged = signSupervisorToken({ id: (await one("SELECT id FROM supervisors WHERE username = 'it-other'")).id, username: 'it-other', name: 'x', gameRoomId: roomId });
  assert.equal((await call('GET', '/staff', forged)).status, 401);

  // ---------- Players: one only here, one in both rooms ----------
  const [onlyHere, both] = [`1212556${code.slice(3)}`, `1212557${code.slice(3)}`];
  const hash = await bcrypt.hash('Player-1234', 4);
  const join = async (phone, room) => db.query("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at, signed_up_at_utc) VALUES (?, ?, 'it-profile', 'IT Player', 'p@example.test', ?, 'approved', '2026-01-01', '2026-01-01')", [phone, room, `IT-${room}-${phone}`]);
  for (const phone of [onlyHere, both]) await join(phone, roomId);
  await join(both, 1);
  for (const phone of [onlyHere, both]) {
    await db.query('INSERT INTO customers (phone, password_hash, last_game_room_id) VALUES (?, ?, ?)', [phone, hash, roomId]);
    await db.query('INSERT INTO customer_usage (phone, game_room_id) VALUES (?, ?)', [phone, roomId]);
    await db.query("INSERT INTO customer_home_screen (phone, device) VALUES (?, 'iphone')", [phone]);
  }
  await db.query('INSERT INTO customer_usage (phone, game_room_id) VALUES (?, 1)', [both]);
  const session = (phone, room) => call('GET', '/customer/session', signCustomerToken(phone, room));
  assert.equal((await session(onlyHere, roomId)).status, 200);

  // ---------- Frozen: closed for players and staff, open for the owner ----------
  assert.equal((await act(1, 'freeze')).body.code, 'HOME_ROOM');
  assert.equal((await act(roomId, 'delete', { roomCode: code })).body.code, 'NOT_FROZEN');
  const frozen = (await act(roomId, 'freeze')).body.room;
  assert.ok(!frozen.isActive && frozen.frozenAt);
  await act(roomId, 'freeze'); // twice is once
  assert.equal(await count('game_room_freezes', 'game_room_id = ?', [roomId]), 1);
  for (const phone of [onlyHere, both]) assert.deepEqual([(await session(phone, roomId)).status, (await session(phone, roomId)).body.code], [401, 'ROOM_FROZEN']);
  assert.equal((await session(both, 1)).status, 200, 'their other room stays open');
  assert.equal((await call('GET', '/staff', bossToken)).body.code, 'ROOM_FROZEN');
  assert.equal((await signIn()).body.code, 'ROOM_FROZEN');
  const playerIn = (phone) => call('POST', '/auth/login', null, { identifier: phone, password: 'Player-1234' });
  assert.equal((await playerIn(onlyHere)).body.code, 'ROOM_FROZEN');
  const bothIn = (await playerIn(both)).body;
  assert.deepEqual([bothIn.gameRoomId, bothIn.gameRooms.length], [1, 1]);
  assert.equal((await call('GET', `/game-rooms/${code}`)).status, 404, 'nobody new can join');
  assert.equal((await call('GET', '/staff', inRoom)).status, 200, 'the owner still gets in');

  // ---------- Deposits made while frozen are kept but never count ----------
  await db.query("UPDATE game_room_freezes SET frozen_at = '2026-06-10 12:00:00' WHERE game_room_id = ?", [roomId]);
  assert.equal((await act(roomId, 'unfreeze')).body.room.isActive, true);
  await db.query("UPDATE game_room_freezes SET unfrozen_at = '2026-06-12 12:00:00' WHERE game_room_id = ?", [roomId]);
  assert.equal((await session(onlyHere, roomId)).status, 200);
  await db.query("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (?, 1, '2026-06-01', 'it')", [roomId]);
  for (const [name, utcTime, eastern] of [['before', '2026-06-10 11:59:59', '2026-06-10 07:59:59'], ['during', '2026-06-11 12:00:00', '2026-06-11 08:00:00'], ['after', '2026-06-12 12:00:00', '2026-06-12 08:00:00']]) {
    await db.query(
      `INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, transaction_status, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd, net_amount_usd)
       VALUES (?, ?, ?, ?, 'send', 'payment', 'Completed', 'IT', ?, ?, 100, 100)`, [`${code}-${name}`, `${code}-${name}`, roomId, onlyHere, utcTime, eastern]);
  }
  const conn = await db.getConnection();
  await applyPayfeRewards(conn, roomId, { full: true });
  await applyPayfeRewards(conn, roomId);
  conn.release();
  const counted = async () => (await db.query('SELECT transaction_id AS id FROM transactions WHERE game_room_id = ? ORDER BY transaction_datetime', [roomId]))[0].map((row) => row.id.replace(`${code}-`, ''));
  assert.deepEqual(await counted(), ['before', 'after']);
  assert.equal(await count('payfe_transactions', 'game_room_id = ?', [roomId]), 3);
  await db.query('UPDATE game_room_payfe_rewards SET enabled = 0 WHERE game_room_id = ?', [roomId]);
  const header = 'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name';
  const line = (id, at) => `${onlyHere},${code}-${id},send,${at},50,1,Completed,P3M,IT`;
  const upload = await importTransactions([header, line('csv-before', '2026-06-10 07:00:00'), line('csv-during', '2026-06-10 08:00:00'), line('csv-after', '2026-06-12 08:00:00')].join('\n'), null, roomId);
  assert.deepEqual([upload.totals.imported, upload.totals.whileFrozen], [2, 1]);

  // ---------- Deleting: ID typed, 30 days, can be undone ----------
  await db.query("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id) VALUES (?, 'customer', 'IT Player', 'hi', ?)", [both, roomId]);
  await db.query("INSERT INTO feed_posts (game_room_id, author_role, author_id, author_name, body, status) VALUES (?, 'supervisor', '1', 'IT', 'post', 'approved')", [roomId]);
  await db.query("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('IT', '', 'Transaction Count', 1, 5, 'Active', ?)", [roomId]);
  const mission = await one('SELECT id FROM daily_missions WHERE game_room_id = ?', [roomId]);
  await db.query('INSERT INTO customer_points_ledger (phone, mission_id, points, activity_date, game_room_id) VALUES (?, ?, 5, CURDATE(), ?)', [both, mission.id, roomId]);
  await act(roomId, 'freeze');
  assert.equal((await act(roomId, 'delete', { roomCode: '1234567' })).body.code, 'WRONG_ROOM_ID');
  const planned = (await act(roomId, 'delete', { roomCode: code })).body.room;
  const days = (new Date(planned.deleteAfter) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30.01, String(days));
  assert.equal((await act(roomId, 'unfreeze')).body.code, 'DELETING');
  await eraseDueRooms();
  assert.equal(await count('game_rooms', 'id = ?', [roomId]), 1, 'not before the 30 days are over');
  assert.equal((await act(roomId, 'keep')).body.room.deleteAfter, null);
  await db.query('UPDATE game_rooms SET delete_after = UTC_TIMESTAMP() - INTERVAL 1 DAY, is_active = 1 WHERE id = ?', [roomId]);
  await eraseDueRooms();
  assert.equal(await count('game_rooms', 'id = ?', [roomId]), 1, 'an open room is never erased');

  // ---------- Erased: nothing of the room is left, and nothing else is touched ----------
  await db.query('UPDATE game_rooms SET is_active = 0 WHERE id = ?', [roomId]);
  await db.query('UPDATE customers SET last_game_room_id = ? WHERE phone = ?', [roomId, both]);
  const [tables] = await db.query("SELECT table_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND column_name = 'game_room_id'");
  const others = async () => Object.fromEntries(await Promise.all(tables.map(async ({ name }) => [name, await count(name, 'game_room_id <> ? OR game_room_id IS NULL', [roomId])])));
  const before = await others();
  await eraseDueRooms();
  assert.equal(await count('game_rooms', 'id = ?', [roomId]), 0);
  for (const { name } of tables) assert.equal(await count(name, 'game_room_id = ?', [roomId]), 0, name);
  const after = await others();
  assert.deepEqual({ ...after, audit_logs: after.audit_logs - 1 }, before, 'only one audit line was added');
  assert.equal(await count('customers', 'phone = ?', [onlyHere]), 0);
  assert.equal(await count('customer_home_screen', 'phone = ?', [onlyHere]), 0);
  assert.equal(await count('customers', 'phone = ? AND last_game_room_id IS NULL', [both]), 1);
  assert.equal((await session(both, 1)).status, 200);
  assert.equal((await call('GET', '/staff', inRoom)).status, 401);

  await db.query('DELETE FROM customer_home_screen WHERE phone = ?', [both]);
  await db.query('DELETE FROM customers WHERE phone = ?', [both]);
  await db.query('DELETE FROM customer_usage WHERE phone = ?', [both]);
  await db.query('DELETE FROM applications WHERE phone = ?', [both]);
});

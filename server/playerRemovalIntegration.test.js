// End to end on a real database: only runs with PLAYER_REMOVAL_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PLAYER_REMOVAL_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The master deletes a player from their own room, and nobody else loses anything', { skip: !ready && 'needs PLAYER_REMOVAL_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'player-removal-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  const count = async (table, where, params) => Number((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params)).n);
  // Whatever an earlier run left, also when it stopped halfway.
  const clean = async () => {
    for (const table of ['lounge_reports', 'lounge_messages', 'support_messages', 'feed_likes', 'feed_fires', 'feed_comments', 'feed_posts', 'referrals', 'customer_points_ledger', 'notifications', 'audit_logs', 'daily_spins', 'game_credit_requests']) await run(`DELETE FROM ${table}`);
    await resetSignupState();
  };
  await clean();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const staff = async (name, room, master) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', ?, ?, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room, master]);
    return signSupervisorToken({ id: (await one('SELECT id FROM supervisors WHERE username = ?', [name])).id, username: name, name, gameRoomId: room });
  };
  const [master, helper, otherMaster] = [await staff('it-del-master', 1, 1), await staff('it-del-helper', 1, 0), await staff('it-del-other', 77, 1)];

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, body: await response.json() };
  };

  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const signUp = async (phone, name) => {
    const made = await createSignupSession({ roomCode, name, phone, email: `d${phone}@example.test`, password: 'TestOnly123', playerMobileId: `D-${phone.slice(-6)}` });
    assert.equal((await verifySignupOtp(phone, made.otpCode)).success, true);
  };
  const [gone, friend, both] = ['12125550811', '12125550812', '12125550813'];
  for (const [phone, name] of [[gone, 'Gone Player'], [friend, 'Friend Player'], [both, 'Both Player']]) await signUp(phone, name);
  await run("UPDATE applications SET status = 'approved'");
  await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, 77, 'it', 'Both Player', 'b@example.test', 'D77', 'approved', NOW())", [both]);
  await run('INSERT IGNORE INTO customer_usage (phone, game_room_id) VALUES (?, 77)', [both]);

  // Something of everything, for the player who goes and for the ones who stay.
  await run("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('IT', '', 'Transaction Count', 1, 5, 'Active', 1)");
  const missionId = (await one('SELECT MAX(id) AS id FROM daily_missions')).id;
  const posts = {};
  for (const [phone, room] of [[gone, 1], [friend, 1], [both, 1], [both, 77]]) {
    await run('INSERT INTO customer_points_ledger (phone, mission_id, points, activity_date, game_room_id) VALUES (?, ?, 5, ?, ?)', [phone, missionId, room === 1 ? '2026-01-02' : '2026-01-03', room]);
    await run("INSERT INTO notifications (recipient_role, recipient_id, title, message, game_room_id) VALUES ('customer', ?, 'T', 'M', ?)", [phone, room]);
    await run("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id) VALUES (?, 'customer', 'P', 'hi', ?)", [phone, room]);
    await run("INSERT INTO lounge_messages (game, customer_phone, sender_name, body, game_room_id) VALUES ('golden-dragon', ?, 'P', 'hi', ?)", [phone, room]);
    posts[`${phone}:${room}`] = (await run("INSERT INTO feed_posts (author_role, author_id, author_name, body, status, game_room_id) VALUES ('customer', ?, 'P', 'post', 'approved', ?)", [phone, room])).insertId;
  }
  // Each writes under the other's post, and likes it.
  for (const [writer, owner] of [[gone, friend], [friend, gone]]) {
    const post = posts[`${owner}:1`];
    await run("INSERT INTO feed_comments (post_id, author_role, author_id, author_name, body, game_room_id) VALUES (?, 'customer', ?, 'P', 'nice', 1)", [post, writer]);
    for (const table of ['feed_likes', 'feed_fires']) await run(`INSERT INTO ${table} (post_id, liker_key) VALUES (?, ?)`, [post, `c:${writer}`]);
  }
  await run("INSERT INTO lounge_reports (message_id, reporter_phone) SELECT id, ? FROM lounge_messages WHERE customer_phone = ?", [friend, gone]);
  await run("INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, transaction_status, occurred_at_utc, occurred_at_eastern) VALUES ('it-del', 'it-del', 1, ?, 'send', 'Completed', '2026-01-02', '2026-01-01') ON DUPLICATE KEY UPDATE phone = VALUES(phone)", [gone]);
  await run("INSERT INTO referrals (game_room_id, inviter_phone, friend_phone, code, status, joined_at_eastern, joined_at_utc, inviter_points, friend_points) VALUES (1, ?, ?, 'A', 'rewarded', NOW(), NOW(), 500, 0), (1, ?, ?, 'B', 'waiting', NOW(), NOW(), 0, 0)", [friend, gone, gone, both]);

  // Only this room's master.
  const remove = (phone, token) => call('DELETE', `/supervisor/players/${phone}`, token);
  assert.equal((await remove(gone, helper)).status, 403);
  assert.equal((await remove(gone, otherMaster)).status, 404);
  assert.equal((await remove(gone, signCustomerToken(gone, 1))).status, 403);
  assert.equal(await count('applications', 'phone = ? AND game_room_id = 1', [gone]), 1);

  const session = (phone, room) => call('GET', '/customer/session', signCustomerToken(phone, room));
  const friendPoints = (await session(friend, 1)).body.pointsBalance;
  const other77 = async () => Object.fromEntries(await Promise.all(['applications', 'customer_usage', 'customer_points_ledger', 'notifications', 'support_messages', 'lounge_messages', 'feed_posts'].map(async (table) => [table, await count(table, 'game_room_id = 77')])));
  const before77 = await other77();

  // ---------- Gone, with everything ----------
  assert.deepEqual((await remove(gone, master)).body, { success: true, name: 'Gone Player' });
  assert.equal((await remove(gone, master)).status, 404);
  const phoneColumns = await run("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND column_name IN ('phone', 'customer_phone', 'inviter_phone', 'friend_phone', 'reporter_phone') AND table_name NOT IN ('payfe_transactions', 'payfe_past_deposits')");
  for (const { t: table, c } of phoneColumns) assert.equal(await count(table, `${c} = ?`, [gone]), 0, `${table}.${c}`);
  for (const table of ['feed_posts', 'feed_comments']) assert.equal(await count(table, 'author_id = ?', [gone]), 0, table);
  for (const table of ['feed_likes', 'feed_fires']) assert.equal(await count(table, 'liker_key = ?', [`c:${gone}`]), 0);
  assert.equal(await count('feed_comments', 'post_id = ?', [posts[`${gone}:1`]]), 0);
  assert.equal(await count('notifications', "recipient_role = 'customer' AND recipient_id = ?", [gone]), 0);
  assert.equal(await count('payfe_transactions', "reference_id = 'it-del'"), 1, 'the payment record stays');
  assert.equal(await count('audit_logs', "action = 'player_deleted' AND target_id = ?", [gone]), 1);
  assert.equal((await session(gone, 1)).status, 401);

  // ---------- The others keep theirs ----------
  assert.equal(await count('feed_posts', 'author_id = ?', [friend]), 1);
  assert.equal((await session(friend, 1)).body.pointsBalance, friendPoints, 'the inviter keeps what they earned');
  assert.ok(friendPoints >= 500);

  // ---------- A player deletes a room from their own list ----------
  const leave = (method, phone, room, token) => call(method, `/customer/game-rooms/${room}/leave`, token || signCustomerToken(phone, room));
  await run("UPDATE customer_points_ledger SET created_at = '2026-01-02 12:00:00' WHERE phone = ?", [both]);
  await run("INSERT INTO daily_spins (game_room_id, phone, spin_day, points, drawn_points, created_at) VALUES (77, ?, '2026-01-02', 40, 40, '2026-01-02 12:00:00')", [both]);
  const both1 = (await session(both, 1)).body.pointsBalance;
  const had = (await leave('GET', both, 77)).body;
  assert.ok(had.points >= 45);
  assert.equal(had.creditWaiting, false);
  // Not while a game credit is waiting, and nobody else's room.
  await run("INSERT INTO game_credit_requests (customer_phone, game_room_id, points, amount_dollars, points_per_dollar, game_name, game_username, status) VALUES (?, 77, 5, 1, 5, 'g', 'u', 'pending')", [both]);
  assert.equal((await leave('POST', both, 77)).status, 409);
  await run('DELETE FROM game_credit_requests WHERE customer_phone = ?', [both]);
  assert.equal((await leave('POST', friend, 77, signCustomerToken(friend, 1))).status, 404);
  const left = (await leave('POST', both, 77)).body;
  assert.deepEqual([left.success, left.pointsLost, left.gameRoomId, left.gameRooms.length], [true, had.points, 1, 1]);
  assert.ok(left.token);
  assert.equal((await session(both, 77)).status, 401);
  assert.equal((await session(both, 1)).body.pointsBalance, both1, 'the other room keeps its points');
  assert.equal(await count('notifications', "game_room_id = 77 AND recipient_role = 'supervisor' AND title = 'A player left'", []) >= 1, true);
  // Staff see that they left, and cannot approve them behind their back.
  const seen = (await call('GET', '/supervisor/customers', otherMaster)).body.customers.find((item) => item.phone === both);
  assert.equal(seen.status, 'left');
  const approve = await fetch(`http://127.0.0.1:${server.address().port}/api/internal/customers/${both}/status`, { method: 'POST', headers: { Authorization: `Bearer ${otherMaster}`, 'Content-Type': 'application/json' }, body: '{"status":"approved"}' });
  assert.equal(approve.status, 409);
  // Back again: a new request, no old points, and the old spin still counts as had.
  const { joinGameRoom } = require('./signupService');
  // (One number can be in one room only now; this player was in two before that.)
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ? AND game_room_id = 1", [both]);
  assert.equal((await joinGameRoom(both, { roomCode: '7777777', playerMobileId: 'D77' }, 1)).success, true);
  await run("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = 1", [both]);
  await run("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = 77", [both]);
  assert.ok((await leave('GET', both, 77)).body.points < had.points);
  assert.equal(await count('daily_spins', 'phone = ? AND game_room_id = 77', [both]), 1);
  const before77b = await other77();

  // ---------- A player of two rooms stays in the other ----------
  assert.equal((await remove(both, master)).status, 200);
  assert.deepEqual(await other77(), before77b);
  assert.equal((await session(both, 77)).status, 200);
  assert.equal((await session(both, 1)).status, 401);

  // ---------- Deleting the only room ends the sign-in, and says so ----------
  assert.equal((await leave('POST', both, 77)).body.gameRoomId, null);
  const signIn = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: both, password: 'TestOnly123' }) });
  assert.equal((await signIn.json()).code, 'NO_GAME_ROOM');
  await signUp(both, 'Both Back');

  // ---------- The same phone can sign up again, as new ----------
  await signUp(gone, 'Gone Again');
  await run("UPDATE applications SET status = 'approved' WHERE phone = ?", [gone]);
  assert.equal((await session(gone, 1)).status, 200);
  assert.equal(await count('customer_points_ledger', "phone = ? AND activity_date = '2026-01-02'", [gone]), 0, 'without the old points');
});

// End to end on a real database: only runs with SCAN_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.SCAN_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Sign Up Scanner, from the pass on the screen to the waiting list', { skip: !ready && 'needs SCAN_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'scan-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken, signBasicUserToken } = require('./auth');
  const { createSignupSession, verifySignupOtp } = require('./signupService');
  const { passMark } = require('./signupScan');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];

  const phone = '12125550401';
  const home = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  await db.query("INSERT IGNORE INTO game_rooms (room_code, name, is_active) VALUES ('7000401', 'Scan Room', 1)");
  const room = await one("SELECT id FROM game_rooms WHERE room_code = '7000401'");
  await db.query('UPDATE game_rooms SET is_active = 1 WHERE id = ?', [room.id]);
  await db.query('DELETE FROM applications WHERE phone = ?', [phone]);
  await db.query('DELETE FROM customers WHERE phone = ?', [phone]);
  await db.query("DELETE FROM notifications WHERE recipient_id = ? OR JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?", [phone, phone]);
  await db.query("DELETE FROM audit_logs WHERE action = 'player_added_by_scan'");
  const created = await createSignupSession({ roomCode: home.room_code, name: 'Scan Test', phone, email: 'scan@example.test', password: 'TestOnly123', playerMobileId: 'M-212-555-401' });
  assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-scan', 'it-scan@example.test', 'x', 'Scan Staff', ?, 1) ON DUPLICATE KEY UPDATE is_active = 1", [room.id]);
  const staff = await one("SELECT id, full_name AS name, email, username, game_room_id AS gameRoomId FROM supervisors WHERE username = 'it-scan'");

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
  const token = signSupervisorToken(staff);
  const scan = (text, as = token) => call('POST', '/supervisor/scan', as, { text });

  const pass = (await call('GET', '/customer/perk-pass', signCustomerToken(phone, 1))).body;
  assert.equal(pass.mark, passMark(pass.code));
  const shared = `https://app.play4perks.com/signup?room=${pass.roomCode}&ref=${pass.code}`;
  const onScreen = `${shared}&t=${pass.mark}`;

  // Only supervisors, and only from the player's own screen.
  assert.equal((await scan(onScreen, null)).status, 401);
  assert.equal((await scan(onScreen, signCustomerToken(phone, 1))).status, 403);
  const [[basic]] = await db.query('SELECT id FROM basic_users LIMIT 1');
  if (basic) assert.notEqual((await scan(onScreen, signBasicUserToken({ id: basic.id, gameRoomId: 1 }))).status, 200);
  assert.deepEqual((await scan(shared)).body.code, 'OLD_PASS', 'a shared link adds nobody');
  assert.equal(JSON.stringify((await scan(shared)).body).includes(phone), false);
  assert.equal((await scan(`${shared}&t=${passMark(pass.code, Date.now() - 20 * 60_000)}`)).body.code, 'OLD_PASS');
  assert.equal((await scan('https://app.play4perks.com/r/7000401')).body.code, 'ROOM_CODE');
  assert.equal((await scan('hello')).body.code, 'NOT_A_PASS');
  assert.equal((await scan(`https://x.test/signup?ref=ZZZZZZ9&t=${passMark('ZZZZZZ9')}`)).body.code, 'NOT_A_PASS');
  assert.equal(await one('SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ?', [phone, room.id]), undefined);

  // One phone number, one game room: a player of another room is refused, without its name.
  const taken = await scan(onScreen);
  assert.deepEqual([taken.status, taken.body.code, JSON.stringify(taken.body).includes(phone)], [409, 'OTHER_ROOM', false]);
  assert.equal(await one('SELECT 1 AS found FROM applications WHERE phone = ? AND game_room_id = ?', [phone, room.id]), undefined);

  // That room turned them down since. Added, still waiting for approval, and both sides hear about it.
  await db.query("UPDATE applications SET status = 'rejected' WHERE phone = ? AND game_room_id = 1", [phone]);
  assert.deepEqual((await call('GET', '/supervisor/scan', token)).body.room, { name: 'Scan Room', roomCode: '7000401' });
  const added = await scan(onScreen);
  assert.deepEqual([added.status, added.body.result, added.body.player, added.body.turnedDownBefore], [201, 'added', { name: 'Scan Test', phone }, false]);
  assert.deepEqual({ ...(await one('SELECT status, player_mobile_id FROM applications WHERE phone = ? AND game_room_id = ?', [phone, room.id])) }, { status: 'pending_review', player_mobile_id: '' });
  assert.equal((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_role = 'supervisor' AND game_room_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?", [room.id, phone])).n > 0, true);
  assert.equal((await one("SELECT title FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND game_room_id = 1 AND event_key LIKE 'room-scan:%'", [phone])).title, 'You asked to join Scan Room');
  assert.equal((await one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'player_added_by_scan' AND game_room_id = ?", [room.id])).n, 1);

  // Again, approved, turned down, and two at the same moment.
  assert.deepEqual([(await scan(onScreen)).status, (await scan(onScreen)).body.result], [200, 'waiting']);
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = ?", [phone, room.id]);
  assert.equal((await scan(onScreen)).body.result, 'member');
  await db.query("UPDATE applications SET status = 'rejected' WHERE phone = ? AND game_room_id = ?", [phone, room.id]);
  const both = await Promise.all([scan(onScreen), scan(onScreen)]);
  assert.deepEqual(both.map(({ body }) => body.result).sort(), ['added', 'waiting']);
  assert.equal(both.find(({ body }) => body.result === 'added').body.turnedDownBefore, true);
  // The player's first room is untouched.
  assert.equal((await one('SELECT status FROM applications WHERE phone = ? AND game_room_id = 1', [phone])).status, 'rejected');
});

// End to end on a real database: only runs with GRANDMASTER_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.GRANDMASTER_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('a grandmaster chooses the masters of each game room', { skip: !ready && 'needs GRANDMASTER_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'grandmaster-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken, signBasicUserToken } = require('./auth');
  const stamp = Date.now().toString().slice(-7);
  const [{ insertId: other }] = await db.query("INSERT INTO game_rooms (room_code, name) VALUES (?, 'Grand Test')", [stamp]);
  const person = async (name, room, isMaster, isOwner = 0) => {
    const username = `${name}${stamp}`;
    const [{ insertId: id }] = await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?)", [username, `${username}@example.test`, name, room, isMaster, isOwner]);
    return { id, username, token: (gameRoomId = room) => signSupervisorToken({ id, username, name, gameRoomId }) };
  };
  const grand = await person('gm-grand', 1, 1, 1);
  const master = await person('gm-master', other, 1);
  const plain = await person('gm-plain', other, 0);
  const home = await person('gm-home', 1, 0);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.query('DELETE FROM supervisors WHERE id IN (?)', [[grand.id, master.id, plain.id, home.id]]);
    await db.query('DELETE FROM basic_users WHERE username LIKE ?', [`gm-%${stamp}`]);
    await db.query('DELETE FROM supervisors WHERE game_room_id = ?', [other]);
    await db.query('DELETE FROM game_rooms WHERE id = ?', [other]).catch(() => {});
    await db.end();
  });
  const call = async (token, method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const set = (token, id, value) => call(token, 'PUT', `/staff/supervisor/${id}/master`, { master: value });
  const mayChangePromos = async (token) => (await call(token, 'PUT', '/promos/happy_hour', {})).body.code !== 'MASTER_ONLY';
  const inOther = grand.token(other);

  // Nobody but a grandmaster: not a master of the same room, not an ordinary supervisor.
  for (const token of [master.token(), plain.token(), home.token()]) {
    for (const id of [plain.id, master.id, grand.id, home.id]) assert.equal((await set(token, id, true)).body.code, 'GRANDMASTER_ONLY');
  }
  assert.equal((await call(master.token(), 'GET', '/staff')).body.canSetMaster, false);
  assert.equal((await call(inOther, 'GET', '/staff')).body.canSetMaster, true);

  // Made a master: works at once with the sign-in they have, in their own room only.
  assert.equal(await mayChangePromos(plain.token()), false);
  const made = await set(inOther, plain.id, true);
  assert.deepEqual([made.status, made.body.staff.isMaster, made.body.staff.isGrandmaster], [200, true, false]);
  assert.equal(await mayChangePromos(plain.token()), true);
  assert.equal((await call(plain.token(1), 'PUT', '/promos/happy_hour', {})).status, 401, 'no other game room opens');
  assert.equal((await call(plain.token(), 'GET', '/owner/rooms')).status === 200, false, 'nothing of a grandmaster');
  assert.equal((await set(inOther, plain.id, true)).status, 200, 'twice does no harm');

  // Taken away: view only at once.
  assert.equal((await set(inOther, plain.id, false)).body.staff.isMaster, false);
  assert.equal(await mayChangePromos(plain.token()), false);
  const [log] = await db.query("SELECT action FROM audit_logs WHERE target_id = ? AND action LIKE 'staff_master%' ORDER BY id", [String(plain.id)]);
  assert.deepEqual(log.map((row) => row.action), ['staff_master_given', 'staff_master_removed']);

  // Only people of the open room, never a grandmaster, never someone switched off.
  assert.equal((await set(inOther, home.id, true)).status, 404);
  assert.equal((await set(grand.token(), grand.id, false)).body.code, 'GRANDMASTER');
  await db.query('UPDATE supervisors SET is_active = 0 WHERE id = ?', [plain.id]);
  assert.equal((await set(inOther, plain.id, true)).body.code, 'SWITCHED_OFF');
  for (const wrong of ['yes', 1, null]) assert.equal((await set(inOther, master.id, wrong)).status, 400);
  assert.equal((await call(inOther, 'PUT', '/staff/supervisor/abc/master', { master: true })).status, 404);

  // A new master account: only a grandmaster adds one, for the open room, never as a grandmaster.
  const fresh = (name) => ({ role: 'master', name: 'New Master', username: `${name}${stamp}`, email: `${name}${stamp}@example.test`, isGrandmaster: true, is_platform_owner: 1, gameRoomId: 1 });
  assert.equal((await call(master.token(), 'POST', '/staff', fresh('gm-no'))).body.code, 'GRANDMASTER_ONLY');
  const added = await call(inOther, 'POST', '/staff', fresh('gm-yes'));
  assert.equal(added.status, 201);
  const [[row]] = await db.query('SELECT game_room_id, is_master, is_platform_owner FROM supervisors WHERE id = ?', [added.body.staff.id]);
  assert.deepEqual([row.game_room_id, row.is_master, row.is_platform_owner].map(Number), [other, 1, 0]);

  // A room's master chooses what a basic user of their own room may open; it counts at once.
  const basic = async (name, room) => {
    const username = `${name}${stamp}`;
    const [{ insertId: id }] = await db.query("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', ?, ?, 1)", [username, `${username}@example.test`, name, room]);
    return { id, token: signBasicUserToken({ id, username, name, gameRoomId: room }) };
  };
  const [ann, far] = [await basic('gm-ann', other), await basic('gm-far', 1)];
  await db.query('UPDATE supervisors SET is_active = 1 WHERE id = ?', [plain.id]);
  const access = (token, id, value) => call(token, 'PUT', `/staff/basic/${id}/access`, { access: value });
  const status = async (path) => (await call(ann.token, 'GET', path)).status;
  assert.deepEqual([await status('/tier-thresholds'), await status('/basic/customers')], [200, 200], 'everything, as before');
  assert.equal((await call(ann.token, 'GET', '/auth/session')).body.access, undefined);

  assert.equal((await access(plain.token(), ann.id, ['chat'])).status, 403, 'not an ordinary supervisor');
  assert.equal((await access(ann.token, ann.id, ['chat'])).status, 403, 'not themselves');
  assert.equal((await access(master.token(), far.id, ['chat'])).status, 404, "not another room's");
  for (const wrong of [[], ['staff'], ['edit_players'], 'chat', null]) assert.equal((await access(master.token(), ann.id, wrong)).status, 400);

  const saved = await access(master.token(), ann.id, ['players', 'missions']);
  assert.deepEqual([saved.status, saved.body.staff.access, saved.body.staff.messengerOnly], [200, ['players', 'missions'], false]);
  assert.deepEqual((await call(ann.token, 'GET', '/auth/session')).body.access, ['players', 'missions']);
  assert.deepEqual([await status('/basic/customers'), await status('/supervisor/missions'), await status('/basic/summary')], [200, 200, 200]);
  for (const path of ['/tier-thresholds', '/game-credit/config', '/birthday/verifications', '/birthday/freeplay', '/support/conversations', '/basic/push', '/feed/posts']) {
    assert.equal((await call(ann.token, 'GET', path)).body.code, 'NO_ACCESS', path);
  }
  assert.equal((await call(ann.token, 'PATCH', '/review/applications/1919', { name: 'X' })).body.code, 'NO_ACCESS', 'sees players, changes nothing');
  assert.equal((await call(ann.token, 'POST', '/internal/customers/1919/status', { status: 'rejected' })).body.code, 'NO_ACCESS');

  const onlyChat = await access(master.token(), ann.id, ['chat']);
  assert.equal(onlyChat.body.staff.messengerOnly, true, 'only the chat is the messenger-only account');
  assert.equal((await call(ann.token, 'GET', '/auth/session')).body.messengerOnly, true);
  const again = await access(inOther, ann.id, require('./staffAccess').AREAS);
  assert.equal(again.body.staff.messengerOnly, false);
  assert.deepEqual([await status('/tier-thresholds'), await status('/basic/customers')], [200, 200]);
  const [[noted]] = await db.query("SELECT COUNT(*) AS total FROM audit_logs WHERE action = 'staff_access_changed' AND target_id = ?", [String(ann.id)]);
  assert.equal(Number(noted.total), 3);
});

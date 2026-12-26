// End to end on a real database: only runs with REPLIES_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.REPLIES_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Saved replies, shared by a room\'s supervisors and staff', { skip: !ready && 'needs REPLIES_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'replies-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  await db.query('DELETE FROM support_saved_replies');
  await db.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', 'OTHER77') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const account = async (table, name, room) => {
    await db.query(`INSERT INTO ${table} (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', ?, ?, 1) ON DUPLICATE KEY UPDATE is_active = 1`, [name, `${name}@example.test`, name, room]);
    return { id: (await one(`SELECT id FROM ${table} WHERE username = ?`, [name])).id, username: name, name, gameRoomId: room };
  };
  const manager = signSupervisorToken(await account('supervisors', 'it-manager', 1));
  const staff = signBasicUserToken(await account('basic_users', 'it-staff', 1));
  const other = signSupervisorToken(await account('supervisors', 'it-other', 77));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const raw = (method, path, token, body) => fetch(`http://127.0.0.1:${server.address().port}/api/support/saved-replies${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const call = async (...args) => { const response = await raw(...args); return { status: response.status, body: await response.json() }; };
  const names = async (token) => (await call('GET', '', token)).body.replies.map((reply) => reply.title);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(1500000, 7)]);

  // Only a room's own team: no players, no visitors.
  assert.equal((await raw('GET', '', null)).status, 401);
  assert.notEqual((await raw('GET', '', signCustomerToken('12125550400', 1))).status, 200);

  // Staff writes one, with emoji and a picture; the manager sees, uses and changes it.
  const made = await call('POST', '', staff, { title: 'Welcome', shortcut: '/Hi', body: 'Hi {first name} 👋\nWelcome!', image: { type: 'image/png', data: png.toString('base64') } });
  assert.equal(made.status, 201);
  const { id } = made.body.reply;
  assert.deepEqual([made.body.reply.shortcut, made.body.reply.body, made.body.reply.hasImage, made.body.reply.updatedBy], ['hi', 'Hi {first name} 👋\nWelcome!', true, 'it-staff']);
  const list = (await call('GET', '', manager)).body;
  assert.equal(list.myName, 'it-manager');
  assert.ok(list.gameRoom);
  assert.equal(list.replies.length, 1);
  assert.ok(Buffer.from(await (await raw('GET', `/${id}/image`, manager)).arrayBuffer()).equals(png));
  const changed = (await call('PUT', `/${id}`, manager, { title: 'Welcome', shortcut: 'hi', body: 'Hello!' })).body.reply;
  assert.deepEqual([changed.body, changed.hasImage, changed.updatedBy], ['Hello!', true, 'it-manager'], 'the picture stays when it is not mentioned');
  assert.equal((await call('PUT', `/${id}`, staff, { title: 'Welcome', shortcut: 'hi', body: 'Hello!', image: null })).body.reply.hasImage, false);
  assert.equal((await raw('GET', `/${id}/image`, staff)).status, 404);

  // One shortcut, one reply, also when saved at the same moment; replies without one are fine.
  const both = await Promise.all([1, 2].map(() => call('POST', '', staff, { title: 'Pay', shortcut: 'pay', body: 'Here' })));
  assert.deepEqual(both.map((answer) => answer.status).sort(), [201, 409]);
  assert.equal((await call('PUT', `/${id}`, staff, { title: 'Welcome', shortcut: 'PAY', body: 'x' })).body.code, 'SHORTCUT_TAKEN');
  for (const title of ['About', 'Zed']) assert.equal((await call('POST', '', manager, { title, body: 'x' })).status, 201);
  assert.deepEqual(await names(staff), ['About', 'Pay', 'Welcome', 'Zed']);
  assert.equal((await call('POST', '', staff, { title: '', body: 'x' })).status, 400);
  assert.equal((await call('POST', '', staff, { title: 'Big', body: 'x', image: { type: 'image/png', data: 'A'.repeat(5000000) } })).status, 413);

  // Another room has its own list and cannot reach this one.
  assert.deepEqual(await names(other), []);
  assert.equal((await call('POST', '', other, { title: 'Pay', shortcut: 'pay', body: 'Ours' })).status, 201);
  for (const method of ['PUT', 'DELETE']) assert.equal((await call(method, `/${id}`, other, method === 'PUT' ? { title: 'x', body: 'x' } : undefined)).status, 404);

  assert.equal((await call('DELETE', `/${id}`, staff)).status, 200);
  assert.equal((await call('DELETE', `/${id}`, manager)).status, 404);
  assert.deepEqual(await names(manager), ['About', 'Pay', 'Zed']);
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM audit_logs WHERE target_type = 'saved_reply' AND target_id = ?", [String(id)])).n) >= 4, true);
});

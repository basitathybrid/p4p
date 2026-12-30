// End to end on a real database: only runs with GAMEROOMS_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.GAMEROOMS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('a gameroom asks to join, the platform owner answers, and rooms ask for features', { skip: !ready && 'needs GAMEROOMS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'gamerooms-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken } = require('./auth');
  const { clearDoneTasks } = require('./doneTasks');
  const { eraseDueRooms } = require('./roomOwner');
  const { easternDateString } = require('./easternTime');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  await run('DELETE FROM gameroom_requests');
  await run('DELETE FROM feature_requests');
  await run("DELETE FROM notifications WHERE recipient_role = 'supervisor'");
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7700077') ON DUPLICATE KEY UPDATE is_active = 1");
  await run('UPDATE supervisors SET is_platform_owner = 0');
  const staff = async (name, room, master, owner = 0) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner), game_room_id = VALUES(game_room_id)", [name, `${name}@example.test`, name, room, master, owner]);
    const [{ id }] = await run('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id, token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const owner = await staff('it-gr-owner', 1, 1, 1);
  const master = await staff('it-gr-master', 1, 1);
  const other = await staff('it-gr-other', 77, 1);
  const plain = await staff('it-gr-plain', 77, 0);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await db.end(); });
  const call = async (who, method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(who && { Authorization: `Bearer ${who.token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const keys = { PAYFE_API_KEY: '', PAYFE_REPORT_SIGNING_SECRET: '' };
  Object.assign(process.env, keys);
  const payfeOf = async (id) => (await run("SELECT enabled, DATE_FORMAT(start_date, '%Y-%m-%d') AS start, updated_by AS `by` FROM game_room_payfe_rewards WHERE game_room_id = ?", [id])).map((row) => ({ ...row }));
  const alerts = async (who) => (await run("SELECT title, message, read_at IS NOT NULL AS seen, game_room_id AS room FROM notifications WHERE recipient_role = 'supervisor' AND recipient_id = ? ORDER BY id", [String(who.id)]));

  // ---------- Sign up as a gameroom ----------
  const code = String(5000000 + Math.floor(Math.random() * 999990));
  const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]).toString('base64');
  const form = { ownerName: 'Test Owner', username: `boss${code}`, distributor: 'Sam, 212 555 0111', promoLink: 'facebook.com/lucky', proof: { type: 'image/png', data: PNG }, roomName: 'IT Lucky Room', roomCode: code, phone: '(212) 555-0901', email: 'Lucky@Example.test', note: ' Hello \n there ' };
  const send = (change) => call(null, 'POST', '/gameroom-requests', { ...form, ...change });
  for (const wrong of [{ ownerName: ' ' }, { roomName: 'x' }, { roomCode: '123' }, { phone: '555' }, { email: 'nope' }, { note: 'x'.repeat(501) }, { username: '123' }, { distributor: '' }, { distributor: 'x'.repeat(256) }, { promoLink: 'javascript:alert(1)' }, { promoLink: 'https://a@b.com/' }, { promoLink: 'nothing' }, { proof: null }, { proof: { type: 'image/png', data: Buffer.from('<svg>').toString('base64') } }, { proof: { type: 'text/html', data: PNG } }, { proof: { type: 'image/png', data: Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(1572864)]).toString('base64') } }, { roomName: { a: 1 } }, { phone: ['2125550901'] }]) {
    assert.equal((await send(wrong)).status, 400, JSON.stringify(wrong).slice(0, 60));
  }
  assert.equal((await send({ roomCode: '7700077' })).body.code, 'ROOM_CODE_TAKEN');
  assert.equal((await send({ website: 'spam' })).status, 201);
  assert.equal((await run('SELECT COUNT(*) AS n FROM gameroom_requests'))[0].n, 0, 'nothing from a script or a wrong form');

  const both = await Promise.all([send(), send()]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409], 'one request per phone, also when sent twice at once');
  const [saved] = await run('SELECT * FROM gameroom_requests');
  assert.deepEqual([saved.phone, saved.email, saved.note, saved.status], ['12125550901', 'lucky@example.test', 'Hello there', 'pending']);
  assert.equal((await run('SELECT COUNT(*) AS n FROM game_rooms WHERE room_code = ?', [code]))[0].n, 0, 'no room opens by itself');
  assert.deepEqual((await alerts(owner)).map(({ title, room }) => [title, room]), [['New gameroom request', 1]]);
  assert.equal((await alerts(master)).length + (await alerts(other)).length, 0, 'only the platform owner hears of it');

  for (const who of [null, master, other, plain]) {
    for (const [method, path] of [['GET', ''], ['POST', `/${saved.id}/approve`], ['POST', `/${saved.id}/reject`]]) {
      assert.equal((await call(who, method, `/supervisor/gameroom-requests${path}`, method === 'POST' ? { username: 'x-room' } : undefined)).status, who ? 403 : 401);
    }
  }
  const list = (await call(owner, 'GET', '/supervisor/gameroom-requests')).body;
  assert.deepEqual([list.waiting.length, list.waiting[0].roomName, list.answered.length], [1, 'IT Lucky Room', 0]);

  assert.deepEqual([list.waiting[0].username, list.waiting[0].distributor, list.waiting[0].promoLink, list.waiting[0].hasProof], [`boss${code}`, 'Sam, 212 555 0111', 'https://facebook.com/lucky', true]);
  const proof = async (who, id = saved.id) => fetch(`http://127.0.0.1:${server.address().port}/api/supervisor/gameroom-requests/${id}/proof`, { headers: who ? { Authorization: `Bearer ${who.token}` } : {} });
  assert.deepEqual([(await proof(null)).status, (await proof(master)).status, (await proof(owner, 999999)).status], [401, 403, 404], 'only the platform owner sees the proof');
  const picture = await proof(owner);
  assert.deepEqual([picture.headers.get('content-type'), Buffer.from(await picture.arrayBuffer()).toString('base64')], ['image/png', PNG]);

  // Approving: a wrong or taken username leaves the request as it was.
  const approve = (body, id = saved.id) => call(owner, 'POST', `/supervisor/gameroom-requests/${id}/approve`, body);
  assert.equal((await approve({ username: '12345' })).status, 400);
  assert.equal((await approve({ username: 'it-gr-other' })).body.code, 'LOGIN_TAKEN');
  assert.equal((await approve({ username: `boss${code}`, email: 'it-gr-other@example.test' })).body.code, 'LOGIN_TAKEN');
  await clearDoneTasks(owner.id, 1);
  assert.equal((await alerts(owner))[0].seen, 0, 'still waiting, so the alert stays');
  const twice = await Promise.all([approve({ username: `boss${code}`, email: `boss${code}@example.test` }), approve({ username: `boss${code}b`, email: `boss${code}b@example.test` })]);
  assert.deepEqual(twice.map(({ status }) => status).sort(), [200, 409], 'two taps make one room');
  const { room, passwordToken } = twice.find(({ status }) => status === 200).body;
  assert.deepEqual(await payfeOf(room.id), [], 'without PayFe on the server the CSV upload stays');
  assert.equal(room.roomCode, code);
  assert.equal(room.features.promos, false, 'what gives rewards starts off');
  assert.equal((await run('SELECT COUNT(*) AS n FROM game_rooms WHERE room_code = ?', [code]))[0].n, 1);
  assert.equal((await call(null, 'POST', '/auth/set-password/check', { token: passwordToken })).body.gameRoom, 'IT Lucky Room');
  await clearDoneTasks(owner.id, 1);
  assert.equal((await alerts(owner))[0].seen, 1, 'answered, so the alert is read');

  // With PayFe on the server a new room's deposits count from its first day.
  Object.assign(process.env, { PAYFE_API_KEY: 'test-key', PAYFE_REPORT_SIGNING_SECRET: 'test-secret' });
  const made = await call(owner, 'POST', '/features/rooms', { name: 'IT Payfe Room', roomCode: String(Number(code) + 5), masterName: 'Payfe Boss', masterUsername: `payfe${code}`, masterEmail: `payfe${code}@example.test` });
  Object.assign(process.env, keys);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(await payfeOf(made.body.room.id), [{ enabled: 1, start: easternDateString(), by: 'New game room' }]);

  // Rejecting, and asking again: at most three times a day from one phone.
  const second = { phone: '2125550902', roomCode: String(Number(code) + 1) };
  for (let round = 0; round < 3; round += 1) {
    assert.equal((await send(second)).status, 201);
    const [{ id }] = await run("SELECT id FROM gameroom_requests WHERE status = 'pending'");
    assert.equal((await call(owner, 'POST', `/supervisor/gameroom-requests/${id}/reject`)).status, 200);
    assert.equal((await approve({ username: 'late-room' }, id)).body.code, 'ALREADY_ANSWERED');
  }
  assert.equal((await send(second)).status, 429);
  assert.equal((await run('SELECT COUNT(*) AS n FROM gameroom_request_proofs'))[0].n, 1, 'the proof of a rejected gameroom is removed');
  await run("INSERT INTO gameroom_requests (owner_name, room_name, room_code, phone, email, status) VALUES ?", [Array.from({ length: 20 }, (_, n) => ['x', 'x', '1', `1212555${1000 + n}`, 'x', 'rejected'])]);
  assert.equal((await send({ phone: '2125550903', roomCode: String(Number(code) + 2) })).status, 429, 'a script cannot fill the list');

  // ---------- Request a Feature ----------
  const key = 'feature-request-key-1';
  const ask = (who, change) => call(who, 'POST', '/supervisor/feature-requests', { title: 'Weekly report', details: 'A report every Monday.\n\nBy email.', requestKey: key, ...change });
  assert.equal((await ask(plain)).status, 403, 'master account only');
  assert.equal((await call(plain, 'GET', '/supervisor/feature-requests')).status, 403);
  assert.equal((await ask(null)).status, 401);
  assert.equal((await ask(owner)).status, 409);
  for (const wrong of [{ title: '' }, { title: 'x'.repeat(81) }, { details: ' ' }, { details: 'x'.repeat(1001) }, { requestKey: 'short' }, { title: { a: 1 } }]) assert.equal((await ask(other, wrong)).status, 400);
  await Promise.all([ask(other), ask(other)]);
  assert.equal((await run('SELECT COUNT(*) AS n FROM feature_requests'))[0].n, 1, 'a double tap sends one');
  await ask(master, { title: 'Room one wish', requestKey: 'feature-request-key-2' });
  const seenBy = async (who) => (await call(who, 'GET', '/supervisor/feature-requests')).body;
  assert.deepEqual((await seenBy(other)).requests.map(({ title }) => title), ['Weekly report'], 'only their own room');
  assert.deepEqual((await seenBy(owner)).requests.map((item) => item.room).length, 2);
  const { id } = (await seenBy(other)).requests[0];
  assert.equal((await call(other, 'PUT', `/supervisor/feature-requests/${id}`, { status: 'done' })).status, 403, 'only the platform owner answers');
  for (const status of ['new', 'constructor', '', null]) assert.equal((await call(owner, 'PUT', `/supervisor/feature-requests/${id}`, { status })).status, 400);
  assert.equal((await call(owner, 'PUT', '/supervisor/feature-requests/999999', { status: 'done' })).status, 404);
  await call(owner, 'PUT', `/supervisor/feature-requests/${id}`, { status: 'planned' });
  await call(owner, 'PUT', `/supervisor/feature-requests/${id}`, { status: 'planned' });
  await call(owner, 'PUT', `/supervisor/feature-requests/${id}`, { status: 'done' });
  assert.deepEqual((await alerts(other)).map(({ title, room: roomId }) => [title, roomId]), [['Your feature request: Planned', 77], ['Your feature request: Done', 77]]);
  assert.equal((await alerts(plain)).length + (await alerts(master)).length, 0);
  await clearDoneTasks(owner.id, 1);
  assert.deepEqual((await alerts(owner)).filter(({ title }) => title === 'New feature request').map(({ seen }) => seen), [1, 0]);
  for (let n = 0; n < 20; n += 1) await ask(other, { requestKey: `feature-request-many-${n}` });
  assert.equal((await ask(other, { requestKey: 'feature-request-one-more' })).status, 429);

  // A room that is erased takes its requests with it.
  await run('UPDATE game_rooms SET is_active = 0, delete_after = UTC_TIMESTAMP() - INTERVAL 1 DAY WHERE id = ?', [room.id]);
  await eraseDueRooms();
  assert.equal((await run('SELECT COUNT(*) AS n FROM gameroom_requests WHERE id = ?', [saved.id]))[0].n, 0);
});

// A grandmaster assigns supervisors to more game rooms: what they see there, and that nobody else sees
// anything of a room that is not theirs. Real database: only runs with STAFF_ROOMS_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.STAFF_ROOMS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Supervisors see the game rooms they are assigned to, and no others', { skip: !ready && 'needs STAFF_ROOMS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'staff-rooms-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const { clearDoneTasks } = require('./doneTasks');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  for (const table of ['chat_help_requests', 'support_messages', 'notifications', 'game_room_features', 'game_credit_requests', 'supervisor_rooms', 'applications']) await run(`DELETE FROM ${table}`);
  for (const [id, name] of [[77, 'Second Room'], [78, 'Third Room']]) await run('INSERT INTO game_rooms (id, name, room_code) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1, delete_after = NULL', [id, name, `${id}`.repeat(4).slice(0, 7)]);
  const boss = async (name, room, master = 0, owner = 0) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, room, master, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id: Number(id), token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const helper = async (name, room) => {
    await run("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', ?, ?, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    return signBasicUserToken({ id: (await one('SELECT id FROM basic_users WHERE username = ?', [name])).id, username: name, name, gameRoomId: room });
  };
  const owner = await boss('sr-owner', 1, 1, 1);
  const lead = await boss('sr-lead', 1); // assigned below
  const master = await boss('sr-master', 1, 1); // a master, not assigned
  const other = await boss('sr-other', 77, 1); // the second room's own master
  const [va, vaSecond, vaThird] = [await helper('sr-va', 1), await helper('sr-va-two', 77), await helper('sr-va-three', 78)];

  // One player in each room, with the same first name, a message and a claim.
  const rooms = [1, 77, 78];
  const phones = { 1: '12125550931', 77: '12125550932', 78: '12125550933' };
  const claims = {};
  for (const room of rooms) {
    const phone = phones[room];
    await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [phone]);
    await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, ?, 'sr', ?, ?, ?, 'approved', NOW())", [phone, room, `Robin Room${room}`, `p${room}@example.test`, `MID-${room}`]);
    await run("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id) VALUES (?, 'customer', 'Customer', ?, ?)", [phone, `Where is my 100% bonus from room ${room}?`, room]);
    claims[room] = Number((await run("INSERT INTO game_credit_requests (game_room_id, customer_phone, game_name, game_username, amount_dollars, points, points_per_dollar, status) VALUES (?, ?, 'Juwa', ?, 5, 500, 100, 'pending')", [room, phone, `MID-${room}`])).insertId);
  }

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    for (const table of ['chat_help_requests', 'support_messages', 'notifications', 'game_credit_requests', 'supervisor_rooms', 'applications']) await run(`DELETE FROM ${table}`);
    await db.end();
  });
  const call = async (method, path, who, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { Authorization: `Bearer ${who.token || who}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const roomIds = async (path, who) => (await call('GET', path, who)).body.rooms.map((room) => room.id);
  const assign = (who, person, list) => call('PUT', `/staff/supervisor/${person.id}/rooms`, who, { rooms: list });

  // ---------- Only a grandmaster assigns ----------
  for (const who of [lead, master, other, va]) assert.equal((await assign(who, lead, [77])).status, 403);
  assert.equal((await run('SELECT 1 FROM supervisor_rooms')).length, 0);
  assert.deepEqual([(await assign(owner, lead, [1])).status, (await assign(owner, lead, ['x'])).status, (await assign(owner, lead, [999999])).status, (await assign(owner, other, [78])).status, (await assign(owner, owner, [77])).status], [400, 400, 409, 404, 409]);

  // Before: everybody only has their own room.
  assert.deepEqual([await roomIds('/support/rooms', lead), await roomIds('/game-credit/requests/rooms', lead)], [[1], [1]]);
  assert.equal((await call('GET', '/support/conversations?room=77', lead)).status, 403);

  assert.deepEqual((await assign(owner, lead, [77])).body.staff.rooms, [77]);
  const staff = (await call('GET', '/staff', owner)).body;
  assert.deepEqual([staff.staff.find((person) => person.id === lead.id && person.role === 'supervisor').rooms, staff.otherRooms.some((room) => room.id === 77), staff.otherRooms.some((room) => room.id === 1)], [[77], true, false]);
  const seenByMaster = (await call('GET', '/staff', master)).body;
  assert.deepEqual([seenByMaster.otherRooms, seenByMaster.staff.some((person) => 'rooms' in person)], [undefined, false]);

  // ---------- What each person can open ----------
  assert.deepEqual(await roomIds('/support/rooms', lead), [1, 77]);
  assert.deepEqual(await roomIds('/game-credit/requests/rooms', lead), [1, 77]);
  for (const who of [master, va]) assert.deepEqual(await roomIds('/support/rooms', who), [1]);
  assert.ok(rooms.every((room) => staff.success && room) && (await roomIds('/support/rooms', owner)).join().includes('77,78'));
  assert.deepEqual((await call('GET', '/support/rooms', lead)).body.rooms.map((room) => room.count), [1, 1]);

  const chats = async (who, room) => (await call('GET', `/support/conversations?room=${room}`, who)).body.conversations?.map((chat) => chat.roomId).sort();
  assert.deepEqual([await chats(lead, 'all'), await chats(lead, 77), await chats(master, 'all'), await chats(va, 'all'), await chats(other, 'all')], [[1, 77], [77], [1], [1], [77]]);
  const requests = async (who, room, q = '') => (await call('GET', `/game-credit/requests?status=pending&room=${room}&q=${encodeURIComponent(q)}`, who)).body.requests?.map((request) => request.room.id).sort();
  assert.deepEqual([await requests(lead, 'all'), await requests(lead, 77), await requests(master, 'all'), await requests(other, 'all')], [[1, 77], [77], [1], [77]]);
  assert.deepEqual([await requests(lead, 'all', 'mid-77'), await requests(lead, 'all', 'robin'), await requests(lead, 'all', 'MID-78'), await requests(lead, 'all', '%')], [[77], [1, 77], [], []]);

  const waiting = async (who, room) => (await call('GET', `/game-credit/summary${room ? `?room=${room}` : ''}`, who)).body.pending;
  assert.deepEqual([await waiting(lead), await waiting(lead, 'all'), await waiting(master, 'all'), await waiting(lead, 78)], [1, 2, 1, undefined]);

  // A room that is not theirs is refused everywhere, for reading and for changing.
  for (const [who, room] of [[lead, 78], [master, 77], [va, 77], [other, 1]]) {
    const chat = `/support/conversations/${phones[room]}`;
    for (const [method, path, body] of [
      ['GET', `/support/conversations?room=${room}`], ['GET', `/support/search?q=bonus&room=${room}`], ['GET', `/support/unread?room=${room}`],
      ['GET', `${chat}/messages?room=${room}`], ['POST', `${chat}/messages?room=${room}`, { message: 'hello' }], ['POST', `${chat}/read?room=${room}`, { throughId: 1 }],
      ['GET', `/support/saved-replies?room=${room}`], ['GET', `/support/events?room=${room}`],
      ['GET', `/game-credit/requests?room=${room}`], ['POST', `/game-credit/requests/${claims[room]}/complete?room=${room}`], ['POST', `/game-credit/requests/${claims[room]}/reject?room=${room}`, { reason: 'Wrong Mobile ID' }],
      ['GET', `/game-credit/config?room=${room}`],
    ]) assert.equal((await call(method, path, who, body)).status, 403, `${method} ${path}`);
    // Without the room in the address it is simply not found in their own.
    assert.notEqual((await call('GET', `${chat}/messages`, who)).status, 200);
    if (who !== va) assert.equal((await call('POST', `/game-credit/requests/${claims[room]}/complete`, who)).status, 404);
  }
  assert.equal((await run("SELECT 1 FROM game_credit_requests WHERE status = 'pending'")).length, 3);
  assert.equal((await run("SELECT 1 FROM support_messages WHERE sender_role <> 'customer'")).length, 0);
  // A player cannot use the address either: they stay in their own room.
  const player = signCustomerToken(phones[1], 1);
  assert.equal((await call('GET', '/support/rooms?room=77', player)).status, 403);
  assert.equal((await call('GET', '/support/conversations/me/messages?room=77', player)).body.messages[0].body, 'Where is my 100% bonus from room 1?');

  // An assigned supervisor works there, but the settings stay the room's master's.
  assert.equal((await call('GET', '/game-credit/config?room=77', lead)).body.canEdit, false);
  assert.equal((await call('PUT', '/game-credit/config?room=77', lead, { pointsPerDollar: 1, claimDay: null, options: [{ amount: 1, active: true }] })).status, 403);
  assert.equal((await call('GET', '/supervisor/customers?room=77', lead)).body.customers?.some((customer) => customer.phone === phones[77]) || false, false, 'nothing else of the room');
  assert.equal((await call('POST', `/support/conversations/${phones[77]}/messages?room=77`, lead, { message: 'We are looking at it.' })).status, 201);
  assert.deepEqual({ ...await one("SELECT game_room_id AS room, customer_phone AS phone FROM support_messages WHERE sender_role = 'supervisor'") }, { room: 77, phone: phones[77] });
  // The player reads the name of their game room; the staff also see who answered.
  const answer = async (path, who) => (await call('GET', path, who)).body.messages.at(-1);
  const read = await answer('/support/conversations/me/messages', signCustomerToken(phones[77], 77));
  assert.deepEqual([read.body, read.senderName, JSON.stringify(read).includes('sr-lead')], ['We are looking at it.', 'Second Room', false]);
  const mine = await answer(`/support/conversations/${phones[77]}/messages?room=77`, lead);
  assert.deepEqual([mine.roomName, mine.senderName, mine.answeredByYou], ['Second Room', 'sr-lead', true]);
  const colleague = await answer(`/support/conversations/${phones[77]}/messages`, other);
  assert.deepEqual([colleague.roomName, colleague.senderName, colleague.answeredByYou], ['Second Room', 'sr-lead', false]);

  // ---------- Search ----------
  const search = async (who, q, room = 'all') => { const { body } = await call('GET', `/support/search?q=${encodeURIComponent(q)}&room=${room}`, who); return [body.conversations.map((chat) => chat.roomId).sort(), body.messages.map((message) => message.roomId).sort()]; };
  assert.deepEqual(await search(lead, 'robin'), [[1, 77], []]);
  assert.deepEqual(await search(lead, 'bonus'), [[], [1, 77]]);
  assert.deepEqual(await search(lead, 'BONUS where', 77), [[], [77]]);
  assert.deepEqual(await search(lead, '100%'), [[], [1, 77]]);
  assert.deepEqual(await search(lead, '1_0'), [[], []]);
  assert.deepEqual(await search(lead, '(212) 555-0932'), [[77], []]);
  assert.deepEqual(await search(lead, 'mid-78'), [[], []]);
  assert.deepEqual([await search(master, 'bonus'), await search(va, 'bonus'), await search(va, 'robin')], [[[], [1]], [[], [1]], [[1], []]]);
  assert.deepEqual(await search(lead, 'b'), [[], []], 'one letter is not a search');

  // ---------- What basic users send on to a manager ----------
  for (const [who, room] of [[va, 1], [vaSecond, 77], [vaThird, 78]]) assert.equal((await call('POST', `/support/conversations/${phones[room]}/help`, who, { note: `Please look, room ${room}` })).status, 201);
  const inbox = async (who, room = 'all') => (await call('GET', `/support/help?room=${room}`, who)).body.rooms?.map((group) => [group.name, group.calls.map((item) => item.note)]);
  const own = (await one('SELECT name FROM game_rooms WHERE id = 1')).name;
  assert.deepEqual(await inbox(lead), [[own, ['Please look, room 1']], ['Second Room', ['Please look, room 77']]]);
  assert.deepEqual([await inbox(lead, 77), await inbox(master), await inbox(other)], [[['Second Room', ['Please look, room 77']]], [[own, ['Please look, room 1']]], [['Second Room', ['Please look, room 77']]]]);
  assert.equal((await call('GET', '/support/help?room=all', va)).status, 403);
  const bells = async (person) => (await run("SELECT title, action_url AS url, game_room_id AS room, metadata FROM notifications WHERE recipient_role = 'supervisor' AND recipient_id = ? AND read_at IS NULL ORDER BY id", [String(person.id)]));
  const callIn = async (room) => (await one('SELECT id FROM chat_help_requests WHERE game_room_id = ?', [room])).id;
  assert.deepEqual((await bells(lead)).map((bell) => [bell.title, bell.url, Number(bell.room)]), [
    ['A manager is needed in the chat', `/supervisor/chat?help=${await callIn(1)}`, 1],
    ['A manager is needed in the chat · Second Room', `/supervisor/chat?help=${await callIn(77)}`, 1],
  ]);
  assert.equal((await bells(master)).length, 1);
  // The alert of the other room stays until the call is finished there.
  await clearDoneTasks(lead.id, 1);
  assert.equal((await bells(lead)).length, 2);
  assert.deepEqual([(await call('GET', `/support/help/${await callIn(77)}`, lead)).body.roomId, (await call('GET', `/support/help/${await callIn(78)}`, lead)).status, (await call('GET', `/support/help/${await callIn(77)}`, master)).status], [77, 404, 404]);
  const report = { issue: 'The player asked for a bonus.', actions: 'Explained how the bonus works.' };
  assert.equal((await call('POST', `/support/help/${await callIn(77)}/report`, lead, report)).status, 404, 'the room has to be named');
  assert.equal((await call('POST', `/support/help/${await callIn(78)}/report?room=78`, lead, report)).status, 403);
  assert.equal((await call('POST', `/support/help/${await callIn(77)}/report?room=77`, lead, report)).status, 200);
  await clearDoneTasks(lead.id, 1);
  assert.deepEqual((await bells(lead)).map((bell) => bell.title), ['A manager is needed in the chat']);

  // ---------- Claims ----------
  const { notifySupervisors } = require('./notificationService');
  await notifySupervisors({ gameRoomId: 77, assigned: true, title: 'New game credit request', message: 'm', eventKey: `game-credit:new:${claims[77]}`, actionUrl: '/supervisor/game-credit?tab=requests&room=77', metadata: { kind: 'game_credit', requestId: claims[77] } });
  await clearDoneTasks(lead.id, 1);
  assert.equal((await bells(lead)).at(-1).title, 'New game credit request · Second Room');
  await run("INSERT IGNORE INTO bonus_unlocks (phone, game_room_id, unlocked_by) VALUES (?, 77, 'test')", [phones[77]]);
  const done = await call('POST', `/game-credit/requests/${claims[77]}/complete?room=77`, lead);
  assert.deepEqual([done.status, done.body.request?.status, done.body.request?.room.id], [200, 'completed', 77]);
  await clearDoneTasks(lead.id, 1);
  assert.equal((await bells(lead)).length, 1);
  assert.equal(Number((await one("SELECT game_room_id AS room FROM audit_logs WHERE action = 'game_credit_completed' ORDER BY id DESC LIMIT 1")).room), 77, 'in the audit log of the room it happened in');

  // ---------- Closed, and taken away again: at once ----------
  await run('UPDATE game_rooms SET is_active = 0 WHERE id = 77');
  assert.deepEqual(await roomIds('/support/rooms', lead), [1]);
  await run('UPDATE game_rooms SET is_active = 1 WHERE id = 77');
  await call('POST', `/support/conversations/${phones[77]}/help`, vaSecond, { note: 'Again' });
  assert.equal((await bells(lead)).length, 2);
  assert.deepEqual((await assign(owner, lead, [])).body.staff.rooms, []);
  assert.deepEqual([await roomIds('/support/rooms', lead), (await call('GET', '/support/conversations?room=77', lead)).status, (await bells(lead)).length], [[1], 403, 1]);
  assert.deepEqual((await run("SELECT id FROM audit_logs WHERE action = 'staff_rooms_changed'")).length >= 2, true);
});

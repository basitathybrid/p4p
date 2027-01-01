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
    await run("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', ?, ?, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1, messenger_only = 1, access_areas = NULL", [name, `${name}@example.test`, name, room]);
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

  // ---------- Members Approval: the same rooms, the same rules ----------
  const news = { 1: '12125550934', 77: '12125550935', 78: '12125550936' };
  const join = (phone, room) => run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, ?, 'sr', ?, 'n@example.test', ?, 'pending_review', NOW())", [phone, room, `Newt Room${room}`, `NEW-${room}`]);
  for (const room of rooms) {
    await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [news[room]]);
    await join(news[room], room);
  }
  const people = async (who, room, status = 'pending', q = '') => { const { status: code, body } = await call('GET', `/member-approvals?status=${status}&room=${room}&q=${encodeURIComponent(q)}`, who); return code === 200 ? body.applications.map((item) => item.room.id).sort() : code; };
  assert.deepEqual([await people(lead, 'all'), await people(lead, 77), await people(master, 'all'), await people(other, 'all'), (await people(owner, 'all'))], [[1, 77], [77], [1], [77], [1, 77, 78]]);
  assert.deepEqual([await people(lead, 'all', 'pending', 'new-77'), await people(lead, 'all', 'pending', '(212) 555-0934'), await people(lead, 'all', 'pending', 'new-78'), await people(lead, 'all', 'approved', 'robin')], [[77], [1], [], [1, 77]]);
  assert.deepEqual((await call('GET', '/member-approvals/rooms', lead)).body.rooms.map((room) => [room.id, room.count]), [[1, 1], [77, 1]]);
  const waits = async (who, room) => (await call('GET', `/member-approvals/summary${room ? `?room=${room}` : ''}`, who)).body.pending;
  assert.deepEqual([await waits(lead), await waits(lead, 'all'), await waits(master, 'all'), await waits(lead, 78)], [1, 2, 1, undefined]);
  // A basic user only when the master ticked the box, only who waits, only their own room.
  assert.equal((await call('GET', '/member-approvals', va)).status, 403);
  await run("UPDATE basic_users SET messenger_only = 0, access_areas = 'approve_players' WHERE username = 'sr-va'");
  assert.deepEqual([await people(va, 'all'), await people(va, 1, 'approved'), await people(va, 77), await roomIds('/member-approvals/rooms', va)], [[1], [1], 403, [1]]);
  assert.deepEqual((await call('GET', '/member-approvals?status=approved', va)).body.applications.map((item) => item.phone), [news[1]]);
  assert.deepEqual(Object.keys((await call('GET', '/member-approvals', va)).body.counts), ['pending']);
  assert.equal((await call('GET', `/member-approvals/${phones[1]}`, va)).status, 409, 'not one who is already in');
  for (const [who, room] of [[lead, 78], [master, 77], [va, 77], [other, 1]]) {
    for (const [method, path, body] of [['GET', ''], ['PATCH', '', { playerId: '1234567' }], ['POST', '/decision', { decision: 'approved' }]]) {
      assert.equal((await call(method, `/member-approvals/${news[room]}${path}?room=${room}`, who, body)).status, 403, `${method} ${path}`);
      assert.equal((await call(method, `/member-approvals/${news[room]}${path}`, who, body)).status, method === 'GET' ? 404 : 400);
    }
  }
  assert.equal((await call('GET', '/member-approvals', signCustomerToken(phones[1], 1))).status, 403);
  assert.equal((await run("SELECT 1 FROM applications WHERE status = 'pending_review'")).length, 3);
  // The alert reaches the supervisor who helps there, stays until it is done, and a newer one replaces it.
  const { notifySignupPending } = require('./notificationService');
  await notifySignupPending(db, news[77], 77);
  await notifySignupPending(db, news[77], 77);
  await clearDoneTasks(lead.id, 1);
  const signup = (await bells(lead)).filter((bell) => bell.title.startsWith('New player'));
  assert.deepEqual(signup.map((bell) => [bell.title, bell.url, Number(bell.room)]), [['New player sign-up · Second Room', `/supervisor/approvals?application=${news[77]}&room=77#pending-applications`, 1]]);
  const decide = (who, body = { decision: 'approved' }) => call('POST', `/member-approvals/${news[77]}/decision?room=77`, who, body);
  assert.equal((await decide(lead)).body.code, 'MISSING_REQUIRED_FIELDS');
  assert.equal((await call('PATCH', `/member-approvals/${news[77]}?room=77`, lead, { playerId: '1234567' })).status, 200);
  assert.deepEqual([(await decide(lead)).body.application.status, (await decide(other)).status], ['approved', 409]);
  await clearDoneTasks(lead.id, 1);
  assert.equal((await bells(lead)).filter((bell) => bell.title.startsWith('New player')).length, 0);
  const decided = await one("SELECT a.review_reviewer AS who, l.game_room_id AS room FROM applications a JOIN audit_logs l ON l.action = 'application_approved' WHERE a.phone = ? ORDER BY l.id DESC LIMIT 1", [news[77]]);
  assert.deepEqual([decided.who, Number(decided.room)], ['sr-lead', 77]);

  // ---------- One player waits in three rooms with the same number: each room decides only for itself ----------
  const same = '12125550937';
  await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [same]);
  for (const room of rooms) await join(same, room);
  const stand = async () => (await run('SELECT game_room_id AS room, status, player_id AS playerId, player_mobile_id AS mobileId, review_reviewer AS who FROM applications WHERE phone = ? ORDER BY game_room_id', [same])).map((row) => [Number(row.room), row.status, row.playerId && Number(row.playerId), row.mobileId, row.who]);
  const fresh = (room) => [room, 'pending_review', null, `NEW-${room}`, null];
  const path = (room, rest = '') => `/member-approvals/${same}${rest}${room === undefined ? '' : `?room=${room}`}`;
  assert.deepEqual((await call('GET', '/member-approvals?room=all&q=0937', lead)).body.applications.map((item) => [item.room.id, item.room.name, item.playerMobileId]).sort(), [[1, own, 'NEW-1'], [77, 'Second Room', 'NEW-77']]);
  // No room, or all of them, never means "my own room".
  for (const room of [undefined, 'all', '', '77x']) for (const who of [lead, master, other, owner]) {
    assert.notEqual((await call('PATCH', path(room), who, { playerId: '1111111' })).status, 200);
    assert.notEqual((await call('POST', path(room, '/decision'), who, { decision: 'approved' })).status, 200);
  }
  assert.deepEqual(await stand(), rooms.map(fresh));
  assert.equal((await call('PATCH', path(77), lead, { playerId: '7777777' })).status, 200);
  assert.deepEqual(await stand(), [fresh(1), [77, 'pending_review', 7777777, 'NEW-77', null], fresh(78)], 'the ID went to the second room only');
  assert.equal((await call('POST', path(1, '/decision'), lead, { decision: 'approved' })).body.code, 'MISSING_REQUIRED_FIELDS', 'an ID of another room does not count');
  const yes = await call('POST', path(77, '/decision'), lead, { decision: 'approved' });
  assert.deepEqual([yes.body.application.status, yes.body.application.gameRoomId], ['approved', 77]);
  assert.deepEqual(await stand(), [fresh(1), [77, 'approved', 7777777, 'NEW-77', 'sr-lead'], fresh(78)]);
  assert.equal((await call('POST', path(1, '/decision'), master, { decision: 'rejected' })).status, 200);
  assert.deepEqual(await stand(), [[1, 'rejected', null, 'NEW-1', 'sr-master'], [77, 'approved', 7777777, 'NEW-77', 'sr-lead'], fresh(78)]);
  assert.deepEqual([(await call('POST', path(78, '/decision'), lead, { decision: 'approved' })).status, (await call('POST', path(78, '/decision'), other, { decision: 'approved' })).status], [403, 403]);
  // The player gets into the room that approved them, and into no other.
  const opens = async (room) => (await call('GET', '/game-credit/me', signCustomerToken(same, room))).status;
  assert.deepEqual([await opens(1), await opens(77), await opens(78)], [401, 200, 403]);
  assert.deepEqual((await run("SELECT game_room_id AS room, action FROM audit_logs WHERE target_id = ? AND action LIKE 'application_%' ORDER BY id DESC LIMIT 2", [same])).map((row) => [Number(row.room), row.action]), [[1, 'application_rejected'], [77, 'application_approved']]);

  // ---------- Game Accounts: the same player asks in three rooms, each room answers only its own request ----------
  const { openRequest } = require('./accountRequests');
  const { unlock } = require('./gameLoginVault');
  await run('DELETE FROM game_account_requests');
  await run('DELETE FROM game_room_features WHERE game_room_id IN (?) AND feature_key = ?', [rooms, 'game_accounts']);
  const wants = {};
  for (const room of rooms) {
    wants[room] = await openRequest(db, { actor: { role: 'customer', phone: same, gameRoomId: room }, phone: same, gameRoomId: room, account: { name: `Newt Room${room}`, email: 'n@example.test', phone: same }, request: { game: 'Golden Dragon', accountType: 'new' } });
  }
  const accounts = async (who, room, status = 'pending', q = '') => { const { status: code, body } = await call('GET', `/game-accounts/requests?status=${status}&room=${room}&q=${encodeURIComponent(q)}`, who); return code === 200 ? body.requests.map((item) => item.room.id) : code; };
  assert.deepEqual([await accounts(lead, 'all'), await accounts(lead, 77), await accounts(lead, 78), await accounts(master, 'all'), await accounts(other, 'all'), await accounts(owner, 'all'), await accounts(owner, 78)], [[1, 77], [77], 403, [1], [77], [1, 77, 78], [78]]);
  assert.deepEqual([await accounts(lead, 'all', 'pending', '(212) 555-0937'), await accounts(lead, 'all', 'pending', 'room77 dragon'), await accounts(lead, 'all', 'pending', 'room78'), await accounts(lead, 'all', 'pending', `ga-${String(wants[1]).padStart(4, '0')}`)], [[1, 77], [77], [], [1]]);
  assert.deepEqual((await call('GET', '/game-accounts/requests/rooms', lead)).body.rooms.map((room) => [room.id, room.count]), [[1, 1], [77, 1]]);
  const asking = async (who, room) => (await call('GET', `/game-accounts/summary${room ? `?room=${room}` : ''}`, who)).body.waiting;
  assert.deepEqual([await asking(lead), await asking(lead, 'all'), await asking(master, 'all'), await asking(lead, 78)], [1, 2, 1, undefined]);
  assert.equal((await call('GET', '/game-accounts/requests/rooms', signCustomerToken(same, 77))).status, 403);
  assert.equal((await call('GET', '/game-accounts/requests', va)).status, 403, 'a basic user without the box');
  await run("UPDATE basic_users SET access_areas = 'game_accounts' WHERE username = 'sr-va'");
  assert.deepEqual([await accounts(va, 'all'), await accounts(va, 77), await roomIds('/game-accounts/requests/rooms', va)], [[1], 403, [1]]);
  // The alert reaches who helps there, leads to that room and stays until it is answered.
  const asks = async () => { await clearDoneTasks(lead.id, 1); return (await bells(lead)).filter((bell) => bell.title.startsWith('New game account')).map((bell) => [bell.title, bell.url]).sort((one, two) => one[1].localeCompare(two[1])); };
  assert.deepEqual(await asks(), [['New game account request', '/supervisor/game-accounts?room=1'], ['New game account request · Second Room', '/supervisor/game-accounts?room=77']]);
  const answers = async () => (await run('SELECT id, game_room_id AS room, status, login_id AS login, login_password AS word, processed_by AS who FROM game_account_requests ORDER BY game_room_id')).map((row) => [Number(row.room), row.status, row.login, row.word && unlock(row.word, Number(row.id)), row.who]);
  const open = (room) => [room, 'pending', null, null, null];
  const give = (id, room, who, action = 'complete', body = { mobileId: `M-${room}`, password: `pw-${room}` }) => call('POST', `/game-accounts/requests/${id}/${action}${room === undefined ? '' : `?room=${room}`}`, who, body);
  // The wrong room, no room, all rooms, or a room that is not theirs: nothing changes.
  for (const [who, id, room] of [[lead, wants[77], 1], [lead, wants[77], undefined], [lead, wants[77], 'all'], [lead, wants[1], 77], [lead, wants[78], 78], [lead, wants[78], 1], [master, wants[77], 77], [other, wants[1], 1], [other, wants[1], 77], [va, wants[77], 77], [owner, wants[78], 77]]) {
    for (const action of ['complete', 'login', 'reject']) assert.ok([403, 404].includes((await give(id, room, who, action, { mobileId: 'X', password: 'X', message: 'wrong' })).status), `${id} ${room} ${action}`);
  }
  assert.deepEqual(await answers(), rooms.map(open));
  const sent = await give(wants[77], 77, lead);
  assert.deepEqual([sent.status, sent.body.request.room, sent.body.request.mobileId], [200, { id: 77, name: 'Second Room' }, 'M-77']);
  assert.deepEqual(await answers(), [open(1), [77, 'completed', 'M-77', 'pw-77', 'sr-lead'], open(78)]);
  assert.deepEqual(await asks(), [['New game account request', '/supervisor/game-accounts?room=1']]);
  assert.equal((await give(wants[77], 77, other)).status, 409, 'answered once only');
  // The login, its message and the audit log are in that room and in no other.
  const logins = async (room) => { const { status, body } = await call('GET', '/game-accounts/me/logins', signCustomerToken(same, room)); return status === 200 ? body.logins.map((item) => item.mobileId) : status; };
  await run("UPDATE applications SET status = 'approved' WHERE phone = ?", [same]);
  assert.deepEqual([await logins(1), await logins(77), await logins(78)], [[], ['M-77'], []]);
  const notes = await run("SELECT game_room_id AS room FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND event_key LIKE 'game-account:%'", [same]);
  assert.deepEqual(notes.map((row) => Number(row.room)), [77]);
  assert.equal(Number((await one("SELECT game_room_id AS room FROM audit_logs WHERE action = 'game_account_completed' ORDER BY id DESC LIMIT 1")).room), 77);
  assert.equal((await give(wants[1], 1, va, 'reject', { message: 'Duplicate request' })).status, 200);
  assert.deepEqual((await answers()).map((row) => row.slice(0, 2)), [[1, 'rejected'], [77, 'completed'], [78, 'pending']]);
  assert.deepEqual(await asks(), []);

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

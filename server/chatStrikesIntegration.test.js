// The 5-minute strikes, end to end on a real database: only runs with STRIKES_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.STRIKES_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A player who waits 5 minutes gives a strike to the basic users who are online', { skip: !ready && 'needs STRIKES_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'strikes-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { giveStrikes, makePresence, presence } = require('./chatStrikes');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  const tables = ['chat_strikes', 'chat_help_requests', 'support_messages', 'notifications', 'game_room_features', 'applications'];
  for (const table of tables) await run(`DELETE FROM ${table}`);
  await run("UPDATE schema_migrations SET applied_at = DATE_SUB(NOW(), INTERVAL 1 YEAR) WHERE id = '108_chat_strikes'");
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1");
  const boss = async (name, room, master = 0, owner = 0) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, room, master, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id: Number(id), token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const helper = async (name, room) => {
    await run("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', ?, ?, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    const { id } = await one('SELECT id FROM basic_users WHERE username = ?', [name]);
    return { id: Number(id), name, roomId: room, token: signBasicUserToken({ id, username: name, name, gameRoomId: room }) };
  };
  const [manager, master, owner, otherMaster] = [await boss('cs-manager', 1), await boss('cs-master', 1, 1), await boss('cs-owner', 77, 1, 1), await boss('cs-other', 77, 1)];
  const [ann, ben, otherVa] = [await helper('cs-ann', 1), await helper('cs-ben', 1), await helper('cs-other-va', 77)];
  let number = 12125550940;
  const player = async (room = 1, status = 'approved') => {
    const phone = String(number += 1);
    await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x') ON DUPLICATE KEY UPDATE phone = phone", [phone]);
    await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at) VALUES (?, ?, 'cs', ?, ?, ?, ?, NOW())", [phone, room, `Player ${phone.slice(-2)}`, `p${phone}@example.test`, `M${phone}`, status]);
    return phone;
  };
  const say = async (phone, secondsAgo, staff = null, room = 1) => Number((await run('INSERT INTO support_messages (customer_phone, sender_role, sender_name, sender_staff_id, body, game_room_id, created_at) VALUES (?, ?, ?, ?, ?, ?, DATE_SUB(NOW(), INTERVAL ? SECOND))', [phone, staff ? staff.role || 'basic' : 'customer', staff?.name || 'Customer', staff?.id || null, 'hello', room, secondsAgo])).insertId);
  const here = (...people) => { const online = makePresence(0); for (const person of people) online.enter(person, 1); return online; };
  const strikes = async () => (await run('SELECT message_id AS message, staff_name AS name FROM chat_strikes ORDER BY id')).map((row) => `${row.message}:${row.name}`);
  const fresh = async () => { for (const table of ['chat_strikes', 'chat_help_requests', 'support_messages']) await run(`DELETE FROM ${table}`); };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    for (const table of tables) await run(`DELETE FROM ${table}`);
    await db.end();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const call = async (method, path, token) => {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, body: await response.json() };
  };

  // ---------- When a strike is given ----------
  const phone = await player();
  const first = await say(phone, 290);
  assert.equal(await giveStrikes({ online: here(ann, ben) }), 0); // 4:50
  await run('UPDATE support_messages SET created_at = DATE_SUB(NOW(), INTERVAL 301 SECOND) WHERE id = ?', [first]);
  await say(phone, 120);
  await say(phone, 20); // more messages of the same wait
  const online = here(ann, ben, otherVa);
  assert.equal(await giveStrikes({ online }), 2);
  assert.equal(await giveStrikes({ online }), 0);
  assert.deepEqual(await strikes(), [`${first}:cs-ann`, `${first}:cs-ben`]);
  // The second message is over 5 minutes later: still the same wait.
  await run('UPDATE support_messages SET created_at = DATE_SUB(created_at, INTERVAL 300 SECOND)');
  assert.equal(await giveStrikes({ online }), 0);

  // A staff answer in time, also from a supervisor, and then a new question starts a new wait.
  await fresh();
  const answered = await player();
  await say(answered, 600);
  await say(answered, 400, { ...manager, role: 'supervisor', name: 'cs-manager' });
  assert.equal(await giveStrikes({ online }), 0);
  const next = await say(answered, 310);
  await giveStrikes({ online: here(ann) });
  assert.deepEqual(await strikes(), [`${next}:cs-ann`]);

  // An old "Thank you" that nobody answered does not hide a new question, and is not counted in the time.
  await fresh();
  const thanks = await player();
  await say(thanks, 90000);
  const question = await say(thanks, 320);
  await say(thanks, 30);
  const listed = async () => (await call('GET', '/conversations', ann.token)).body.conversations.find((row) => row.phone === thanks);
  assert.ok(Math.abs((await listed()).strikeSeconds - 320) < 5 && (await listed()).waitingSeconds > 89000);
  assert.equal(await giveStrikes({ online: here(ann) }), 1);
  assert.equal(await giveStrikes({ online: here(ann) }), 0);
  assert.deepEqual(await strikes(), [`${question}:cs-ann`]);
  await say(thanks, 10, ann);
  assert.equal((await listed()).strikeSeconds, null);
  const { averageSeconds } = (await call('GET', '/strikes', master.token)).body.team.find((row) => row.name === 'cs-ann');
  assert.ok(Math.abs(averageSeconds - 310) < 5, String(averageSeconds));

  // Nobody online, or only someone who came after the player wrote.
  await fresh();
  const alone = await say(phone, 310);
  const late = makePresence(0);
  late.enter(ann, Date.now() - 60 * 1000);
  assert.equal(await giveStrikes({ online: late }), 0);
  assert.deepEqual(await strikes(), [`${alone}:`]);
  assert.equal(await giveStrikes({ online }), 0); // it stays "nobody online"

  // Never: a wait from before the server started, an old one, a chat sent to a manager, a player who was
  // turned away, and a game room whose chat is off.
  await fresh();
  const wait = await say(phone, 310);
  assert.equal(await giveStrikes({ online: makePresence(Date.now() - 200 * 1000) }), 0);
  assert.deepEqual(await strikes(), []);
  await run("INSERT INTO chat_help_requests (game_room_id, customer_phone, asked_by_id, asked_by_name, open_mark) VALUES (1, ?, ?, 'cs-ann', 'x')", [phone, ann.id]);
  await say(await player(), 3600);
  await say(await player(1, 'rejected'), 310);
  await say(await player(77), 310, null, 77);
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (77, 'support_chat', 0)");
  assert.equal(await giveStrikes({ online }), 0);
  assert.deepEqual(await strikes(), []);
  await run('DELETE FROM chat_help_requests');
  await run('DELETE FROM game_room_features');
  assert.equal(await giveStrikes({ online }), 3);
  assert.ok((await strikes()).includes(`${wait}:cs-ben`));

  // ---------- The open messenger is what makes somebody online ----------
  const closer = new AbortController();
  const streams = await Promise.all([ann.token, master.token, signCustomerToken(phone, 1)].map((token) => fetch(`${base}/events`, { headers: { Authorization: `Bearer ${token}` }, signal: closer.signal })));
  assert.deepEqual(streams.map((stream) => stream.status), [200, 200, 200]);
  assert.deepEqual(presence.there(1, Date.now()).map((person) => person.name), ['cs-ann']);
  closer.abort();
  for (let i = 0; i < 40 && presence.there(1, Date.now(), Date.now() + 61 * 1000).length; i += 1) await new Promise((resolve) => { setTimeout(resolve, 25); });
  assert.equal(presence.there(1, Date.now(), Date.now() + 61 * 1000).length, 0);

  // ---------- What masters read ----------
  await fresh();
  const [fast, slow, other] = [await player(), await player(), await player(77)];
  await say(fast, 2000); await say(fast, 1990); await say(fast, 1940, ann); await say(fast, 1930, ann); // 60 s
  await say(fast, 1900); await say(fast, 1780, ann); // 120 s
  const missed = await say(slow, 1000);
  await run("INSERT INTO chat_strikes (message_id, game_room_id, basic_user_id, staff_name) VALUES (?, 1, ?, 'cs-ann'), (?, 1, ?, 'cs-ben')", [missed, ann.id, missed, ben.id]);
  await say(slow, 600, ben); // 400 s
  const night = await say(slow, 590);
  await run('INSERT INTO chat_strikes (message_id, game_room_id, basic_user_id, staff_name) VALUES (?, 1, 0, \'\')', [night]);
  await say(slow, 100, ben); // nobody was online: not in the average
  const there = await say(other, 700, null, 77);
  await run("INSERT INTO chat_strikes (message_id, game_room_id, basic_user_id, staff_name) VALUES (?, 77, ?, 'cs-other-va')", [there, otherVa.id]);

  for (const token of [manager.token, ann.token, signCustomerToken(phone, 1)]) {
    assert.equal((await call('GET', '/strikes', token)).status, 403);
    assert.equal((await call('DELETE', '/strikes/1', token)).status, 403);
  }
  const { body } = await call('GET', '/strikes', master.token);
  const of = (data, name) => { const { strikes: count, answers, averageSeconds, onTimePercent } = data.team.find((row) => row.name === name); return [count, answers, averageSeconds && Math.round(averageSeconds / 10) * 10, onTimePercent]; }; // the clock may tick on meanwhile
  assert.deepEqual([of(body, 'cs-ann'), of(body, 'cs-ben')], [[1, 2, 90, 100], [1, 1, 400, 0]]);
  assert.equal(body.team.some((row) => row.name === 'cs-other-va'), false);
  assert.deepEqual([body.owner, body.rooms, body.nobodyOnline, body.strikes.length, body.strikes.some((row) => row.roomId !== 1)], [false, [], 1, 3, false]);
  const mine = body.strikes.find((row) => row.staff === 'cs-ben');
  assert.deepEqual([mine.waitedSeconds, mine.body, mine.nobody], [400, 'hello', false]);
  assert.equal(JSON.stringify(body).includes(slow), false); // no phone numbers
  assert.equal((await call('GET', `/strikes?person=${ben.id}`, master.token)).body.strikes.length, 1);
  assert.equal((await call('GET', '/strikes?only=77', master.token)).status, 403);
  assert.deepEqual((await call('GET', '/strikes', otherMaster.token)).body.strikes.map((row) => row.staff), ['cs-other-va']);
  const all = (await call('GET', '/strikes', owner.token)).body;
  assert.deepEqual([all.owner, all.strikes.length, all.rooms.some((room) => room.id === 77)], [true, 4, true]);
  assert.deepEqual((await call('GET', '/strikes?only=77', owner.token)).body.strikes.length, 1);

  // Taken back and put back again.
  assert.equal((await call('DELETE', `/strikes/${mine.id}`, otherMaster.token)).status, 404);
  assert.equal((await call('DELETE', `/strikes/${mine.id}`, master.token)).status, 200);
  const after = (await call('GET', '/strikes', master.token)).body;
  assert.deepEqual([of(after, 'cs-ben')[0], after.strikes.find((row) => row.id === mine.id).removedBy], [0, 'cs-master']);
  assert.equal((await call('POST', `/strikes/${mine.id}`, master.token)).status, 200);
  assert.equal(of((await call('GET', '/strikes', master.token)).body, 'cs-ben')[0], 1);
  // "Nobody online" belongs to nobody, so there is nothing to take back.
  const nobody = after.strikes.find((row) => row.nobody);
  assert.equal((await call('DELETE', `/strikes/${nobody.id}`, master.token)).status, 404);
});

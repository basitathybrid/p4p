// "Ask a manager" and the incident reports, end to end on a real database: only runs with CHATHELP_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CHATHELP_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A basic user calls a manager, who writes what happened for the master', { skip: !ready && 'needs CHATHELP_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'chat-help-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['chat_help_requests', 'support_messages', 'notifications', 'game_room_features']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const boss = async (name, room, master = 0, owner = 0) => {
    await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master), is_platform_owner = VALUES(is_platform_owner)", [name, `${name}@example.test`, name, room, master, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id: String(id), token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const [manager, master, owner, otherMaster] = [await boss('ch-manager', 1), await boss('ch-master', 1, 1), await boss('ch-owner', 77, 1, 1), await boss('ch-other', 77, 1)];
  const helper = async (name, room) => {
    await db.query("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', ?, ?, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    return signBasicUserToken({ id: (await one('SELECT id FROM basic_users WHERE username = ?', [name])).id, username: name, name, gameRoomId: room });
  };
  const [va, secondVa, otherVa] = [await helper('ch-va', 1), await helper('ch-va-two', 1), await helper('ch-va-other', 77)];
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  await resetSignupState();
  const phone = '12125550921';
  if (!await one('SELECT phone FROM applications WHERE phone = ?', [phone])) {
    const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
    const created = await createSignupSession({ roomCode, name: 'Help Player', phone, email: 'help@example.test', password: 'TestOnly123', playerMobileId: 'H-0921' });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  }
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  await db.query("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id) VALUES (?, 'customer', 'Customer', 'My deposit is missing', 1)", [phone]);
  await db.query('DELETE FROM notifications');
  const player = signCustomerToken(phone, 1);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.query('DELETE FROM support_messages');
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/support${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const chat = `/conversations/${phone}`;
  const bells = async (key) => (await db.query('SELECT recipient_id AS id, message, action_url AS url FROM notifications WHERE event_key LIKE ? ORDER BY id', [key]))[0];

  // Only this room's basic users can call.
  assert.equal((await call('POST', `${chat}/help`, player, {})).status, 403);
  assert.equal((await call('POST', `${chat}/help`, otherVa, {})).status, 404);
  assert.equal((await call('POST', `${chat}/help`, manager.token, {})).status, 403);
  assert.equal((await call('POST', `${chat}/help`, va, { note: 'x'.repeat(301) })).status, 400);

  // Quick presses and a second VA make one call. The alert opens the chat without naming the number.
  const presses = await Promise.all([call('POST', `${chat}/help`, va, { note: ' Deposit missing ' }), call('POST', `${chat}/help`, va, {}), call('POST', `${chat}/help`, secondVa, {})]);
  assert.deepEqual(presses.map((press) => press.status).sort(), [200, 200, 201]);
  const row = await one('SELECT id, player_name AS player, asked_by_name AS askedBy FROM chat_help_requests');
  assert.equal((await one('SELECT COUNT(*) AS n FROM chat_help_requests')).n, 1);
  assert.equal(row.player, 'Help Player');
  const called = await bells('chat-help:new:%');
  for (const { id } of [manager, master, owner]) assert.equal(called.filter((bell) => bell.id === id).length, 1);
  assert.equal(called.some((bell) => bell.id === otherMaster.id), false);
  assert.equal(called[0].url, `/supervisor/chat?help=${row.id}`);
  assert.ok(called.every((bell) => !`${bell.message}${bell.url}`.includes(phone)));

  // It leads to the chat, for this room's supervisors only.
  assert.equal((await call('GET', `/help/${row.id}`, manager.token)).body.conversation, phone);
  assert.equal((await call('GET', `/help/${row.id}`, otherMaster.token)).status, 404);
  // A grandmaster is told which room it is in.
  assert.deepEqual([(await call('GET', `/help/${row.id}`, owner.token)).status, (await call('GET', `/help/${row.id}`, owner.token)).body.roomId], [200, 1]);
  assert.equal((await call('GET', `/help/${row.id}`, va)).status, 403);

  // Staff see it in the chat and the list, the player never does.
  const helpIn = async (token) => (await call('GET', `${chat}/messages`, token)).body.help;
  const caller = row.askedBy === 'ch-va' ? va : secondVa;
  assert.deepEqual([(await helpIn(caller)).mine, (await helpIn(caller === va ? secondVa : va)).mine, (await helpIn(manager.token)).askedBy], [true, false, row.askedBy]);
  assert.equal(await helpIn(player), undefined);
  assert.equal((await call('GET', '/conversations', manager.token)).body.conversations[0].needsManager, true);

  // Finished only with both parts written, by this room's supervisors, once.
  const good = { issue: 'The deposit did not show up.', actions: 'Checked PayFe and added it.' };
  const report = (token, body = good) => call('POST', `/help/${row.id}/report`, token, body);
  for (const wrong of [{}, { issue: good.issue }, { ...good, actions: ' ok ' }, { ...good, issue: 'x'.repeat(1001) }]) assert.equal((await report(manager.token, wrong)).status, 400);
  assert.equal((await report(va)).status, 403);
  assert.equal((await report(player)).status, 403);
  assert.equal((await report(otherMaster.token)).status, 404);
  assert.deepEqual((await Promise.all([report(manager.token), report(master.token)])).map((sent) => sent.status).sort(), [200, 409]);
  assert.equal(await helpIn(manager.token), null);
  assert.equal((await call('GET', '/conversations', manager.token)).body.conversations[0].needsManager, false);

  // The master and the grandmaster hear about it; the ordinary supervisor does not read reports.
  assert.deepEqual((await bells('chat-help:report:%')).map((bell) => bell.id).filter((id) => [manager.id, master.id, owner.id, otherMaster.id].includes(id)).sort(), [master.id, owner.id].sort());
  for (const token of [manager.token, va, player]) assert.equal((await call('GET', '/incident-reports', token)).status, 403);
  const { reports, people } = (await call('GET', '/incident-reports', master.token)).body;
  assert.equal(reports.length, 1);
  assert.deepEqual([reports[0].status, reports[0].issue, reports[0].actions, reports[0].here], ['done', good.issue, good.actions, true]);
  assert.deepEqual(people, [{ name: row.askedBy, calls: 1 }]);
  assert.equal((await call('GET', '/incident-reports', otherMaster.token)).body.reports.length, 0);
  assert.equal((await call('GET', '/incident-reports', owner.token)).body.reports[0].here, false);

  // Asked again and taken back: only by the one who asked.
  assert.equal((await call('POST', `${chat}/help`, va, {})).status, 201);
  assert.equal((await call('POST', `${chat}/help/cancel`, secondVa)).status, 409);
  assert.equal((await call('POST', `${chat}/help/cancel`, va)).status, 200);
  assert.equal((await call('GET', '/incident-reports?staff=ch-va', master.token)).body.reports[0].status, 'cancelled');

  // Taken back while a manager was writing: the report can still be sent, once, by this room only.
  const { id: takenBack } = await one("SELECT id FROM chat_help_requests WHERE status = 'cancelled'");
  assert.deepEqual((({ status, finishedBy }) => [status, finishedBy])((await call('GET', `/help/${takenBack}`, manager.token)).body), ['cancelled', null]);
  const late = (token) => call('POST', `/help/${takenBack}/report`, token, good);
  assert.equal((await late(otherMaster.token)).status, 404);
  assert.equal((await late(va)).status, 403);
  assert.equal((await late(manager.token)).status, 200);
  const again = await late(master.token);
  assert.deepEqual([again.status, again.body.message], [409, 'ch-manager already finished this one.']);
  assert.deepEqual((({ status, finishedBy }) => [status, finishedBy])((await call('GET', `/help/${takenBack}`, master.token)).body), ['done', 'ch-manager']);
  assert.equal((await call('GET', '/incident-reports?staff=ch-va', master.token)).body.reports[0].status, 'done');

  // A case that took long: a grandmaster asks the supervisor who solved it to explain, once.
  await db.query('DELETE FROM notifications');
  await db.query("UPDATE chat_help_requests SET created_at = NOW() - INTERVAL 92 MINUTE WHERE id = ?", [takenBack]);
  const explain = (token, id = takenBack, body = { note: 'Why so long?' }) => call('POST', `/help/${id}/explain`, token, body);
  const mine = async (token) => (await call('GET', '/explanations', token)).body.explanations;
  const answer = (token, text = 'The player was away for an hour.') => call('POST', `/help/${takenBack}/explanation`, token, { answer: text });
  const seen = async (token) => (await call('GET', '/incident-reports', token)).body.reports.find((item) => item.id === Number(takenBack));
  for (const token of [master.token, manager.token, otherMaster.token, va, player]) assert.equal((await explain(token)).status, 403);
  assert.equal((await explain(owner.token, row.id)).status, 409); // solved at once
  assert.equal((await explain(owner.token, 999999)).status, 404);
  assert.equal((await explain(owner.token, takenBack, { note: 'x'.repeat(301) })).status, 400);
  assert.equal((await answer(manager.token)).status, 404); // nobody asked yet
  assert.deepEqual([(await seen(owner.token)).canAsk, (await seen(owner.token)).explain, (await seen(master.token)).canAsk], [true, null, undefined]);
  assert.deepEqual((await Promise.all([explain(owner.token), explain(owner.token)])).map((sent) => sent.status).sort(), [200, 409]);
  const asked = await bells('chat-help:explain:%');
  assert.deepEqual(asked.map((bell) => [bell.id, bell.url]), [[manager.id, `/supervisor/incident-reports?explain=${takenBack}`]]);
  assert.match(asked[0].message, /Why so long\?/);
  assert.deepEqual([(await mine(manager.token)).map((item) => [item.id, item.note]), await mine(master.token), await mine(owner.token)], [[[Number(takenBack), 'Why so long?']], [], []]);
  for (const token of [va, player]) assert.equal((await call('GET', '/explanations', token)).status, 403);
  // The alert waits for the answer, which only the supervisor who was asked can write.
  const { clearDoneTasks } = require('./doneTasks');
  assert.equal(await clearDoneTasks(manager.id, 1), 0);
  for (const [token, status] of [[master.token, 404], [owner.token, 404], [va, 403], [player, 403]]) assert.equal((await answer(token)).status, status);
  for (const text of ['', ' busy ', 'x'.repeat(1001)]) assert.equal((await answer(manager.token, text)).status, 400);
  assert.deepEqual((await Promise.all([answer(manager.token), answer(manager.token)])).map((sent) => sent.status).sort(), [200, 409]);
  assert.equal(await clearDoneTasks(manager.id, 1), 1);
  assert.deepEqual(await mine(manager.token), []);
  assert.deepEqual((await bells('chat-help:explained:%')).map((bell) => bell.id), [owner.id]);
  const told = await seen(owner.token);
  assert.deepEqual([told.canAsk, told.explain.note, told.explain.answer], [false, 'Why so long?', 'The player was away for an hour.']);
  assert.equal(JSON.stringify(await seen(master.token)).includes('away for an hour'), false);
});

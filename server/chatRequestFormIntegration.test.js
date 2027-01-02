// The game account form in the chat, end to end on a real database: only runs with CHATFORM_IT=1,
// NODE_ENV=test and a database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.CHATFORM_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('The staff send a form in the chat, the player fills it in, the supervisors answer', { skip: !ready && 'needs CHATFORM_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'chat-form-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signBasicUserToken, signCustomerToken, signSupervisorToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['game_account_requests', 'support_messages', 'notifications', 'game_room_features']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-form', 'f@example.test', 'x', 'Form Boss', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const boss = signSupervisorToken({ id: (await one("SELECT id FROM supervisors WHERE username = 'it-form'")).id, username: 'it-form', name: 'Form Boss', gameRoomId: 1 });
  const helper = async (name, room) => {
    await db.query("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active, messenger_only) VALUES (?, ?, 'x', ?, ?, 1, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    return signBasicUserToken({ id: (await one('SELECT id FROM basic_users WHERE username = ?', [name])).id, username: name, name, gameRoomId: room });
  };
  const va = await helper('it-form-va', 1);
  const otherVa = await helper('it-form-other', 77);

  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  await resetSignupState();
  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const phones = ['12125550911', '12125550912'];
  for (const phone of phones) {
    if (!await one('SELECT phone FROM applications WHERE phone = ?', [phone])) {
      const created = await createSignupSession({ roomCode, name: 'Form Player', phone, email: `f${phone}@example.test`, password: 'TestOnly123', playerMobileId: `F-${phone.slice(-4)}` });
      assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    }
    await db.query("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id) VALUES (?, 'customer', 'Customer', 'I lost my game ID', 1)", [phone]);
  }
  await db.query("UPDATE applications SET status = 'approved' WHERE phone IN (?)", [phones]);
  const [player, stranger] = phones.map((phone) => signCustomerToken(phone, 1));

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
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const chat = `/support/conversations/${phones[0]}`;
  const send = (kind, token = va, path = chat) => call('POST', `${path}/request-card`, token, { kind });
  const cards = async (token, path = chat) => (await call('GET', `${path}/messages`, token)).body.messages.filter((message) => message.card);

  // Only this room's staff can send one, and only the two forms there are.
  assert.equal((await send('lost', player)).status, 403);
  assert.equal((await send('lost', otherVa)).status, 404);
  for (const kind of ['nope', '', undefined, 'constructor', ['lost']]) assert.equal((await send(kind)).status, 400, String(kind));
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'game_accounts', 0)");
  assert.equal((await send('lost')).status, 403);
  await db.query("UPDATE game_room_features SET feature_key = 'live_chat', enabled = 1");
  assert.equal((await send('lost')).status, 403);
  await db.query('DELETE FROM game_room_features');
  assert.equal((await cards(va)).length, 0);

  assert.equal((await send('lost')).status, 201);
  assert.equal((await send('new', boss)).status, 201);
  const [lost, fresh] = await cards(player);
  assert.deepEqual([lost.card, fresh.card], [{ kind: 'lost', answer: null }, { kind: 'new', answer: null }]);
  assert.match(lost.body, /^Lost game ID/);

  // What the player fills in is checked; someone else's form is not found.
  const good = { game: 'Golden Dragon', needs: ['password', 'lost_id', 'other'], note: '  My old\nphone broke ' };
  const answer = (changes = {}, token = player, id = lost.id) => call('POST', `/game-accounts/me/chat-forms/${id}`, token, { ...good, ...changes });
  for (const wrong of [{ game: 'Nope' }, { needs: [] }, { needs: 'lost_id' }, { needs: ['nope'] }, { note: ' ' }, { note: 'x'.repeat(201) }]) assert.equal((await answer(wrong)).status, 400, JSON.stringify(wrong));
  assert.equal((await answer({}, stranger)).status, 404);
  assert.equal((await answer({}, va)).status, 403);
  const plain = await one("SELECT id FROM support_messages WHERE customer_phone = ? AND request_card IS NULL", [phones[0]]);
  assert.equal((await answer({}, player, plain.id)).status, 404);
  assert.equal((await one('SELECT COUNT(*) AS n FROM game_account_requests')).n, 0);

  // Three quick taps send it once; the supervisors read what was ticked.
  assert.deepEqual((await Promise.all([answer(), answer(), answer()])).map((tap) => tap.status).sort(), [201, 409, 409]);
  const bell = await one("SELECT message, action_url AS url FROM notifications WHERE recipient_role = 'supervisor' AND event_key LIKE 'game-account:new:%' LIMIT 1");
  assert.deepEqual({ ...bell }, { message: 'Form Player, Golden Dragon: lost Mobile ID, forgot password, something else.', url: '/supervisor/game-accounts?room=1' });
  const [request] = (await call('GET', '/game-accounts/requests', boss)).body.requests;
  assert.deepEqual([request.needs, request.note, request.accountType, request.fullName, request.email, request.phone],
    [['lost_id', 'password', 'other'], 'My old phone broke', 'existing', 'Form Player', `f${phones[0]}@example.test`, phones[0]]);
  // The same game again waits; a note without its tick is dropped; the other form is a new account.
  assert.equal((await answer({ needs: ['new_account'] }, player, fresh.id)).body.code, 'ALREADY_WAITING');
  assert.equal((await answer({ game: 'Magic City', needs: ['new_account'], note: 'not ticked' }, player, fresh.id)).status, 201);
  assert.deepEqual({ ...await one('SELECT account_type AS type, player_note AS note FROM game_account_requests WHERE chat_message_id = ?', [fresh.id]) }, { type: 'new', note: null });

  // The staff who only answer chats see how it stands, never the login, and cannot answer requests.
  assert.equal((await call('GET', '/game-accounts/requests', va)).status, 403);
  assert.equal((await call('POST', `/game-accounts/requests/${request.id}/complete`, va, { mobileId: 'M', password: 'P' })).status, 403);
  assert.equal((await call('POST', `/game-accounts/requests/${request.id}/complete`, boss, { mobileId: 'M-120', password: 'Dr@gon-55' })).status, 200);
  const second = (await cards(player))[1].card.answer;
  assert.equal((await call('POST', `/game-accounts/requests/${Number(second.code.slice(3))}/reject`, boss, { message: 'Account not found' })).status, 200);
  for (const token of [va, player]) {
    const seen = await cards(token);
    assert.deepEqual(seen.map(({ card }) => [card.answer.game, card.answer.status, card.answer.message]), [['Golden Dragon', 'completed', null], ['Magic City', 'rejected', 'Account not found']]);
    assert.equal(/M-120|Dr@gon-55/.test(JSON.stringify(seen)), false);
  }
  assert.equal((await call('GET', '/game-accounts/me/logins', player)).body.logins[0].mobileId, 'M-120');
  // The form on the player's own page still works without ticks.
  assert.equal((await call('POST', '/game-accounts/me/requests', player, { game: 'Dragon Fury', accountType: 'new', fullName: 'Form Player', email: 'f@example.test', phone: '2125550911' })).status, 201);
});

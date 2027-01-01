// End to end on a real database: only runs with NICKNAME_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.NICKNAME_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A lounge nickname hides the real name from players, never from staff', { skip: !ready && 'needs NICKNAME_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'nickname-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['lounge_reports', 'lounge_messages', 'lounge_bans', 'game_room_features']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-nick', 'it-nick@example.test', 'x', 'Boss Person', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const staff = signSupervisorToken({ id: (await one("SELECT id FROM supervisors WHERE username = 'it-nick'")).id, username: 'it-nick', name: 'Boss Person', gameRoomId: 1 });
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  await resetSignupState();
  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const phones = ['12125550701', '12125550702', '12125550703'];
  const names = ['Kay Realname', 'Mel Othername', 'Wait Ingname'];
  for (const [index, phone] of phones.entries()) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode, name: names[index], phone, email: `n${phone}@example.test`, password: 'TestOnly123', playerMobileId: `N-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  }
  await db.query("UPDATE applications SET lounge_nickname = NULL, status = IF(phone = ?, 'pending_review', 'approved') WHERE phone IN (?)", [phones[2], phones]);
  const [kay, mel, waiting] = phones.map((phone) => signCustomerToken(phone, 1));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    for (const table of ['lounge_reports', 'lounge_messages']) await db.query(`DELETE FROM ${table}`);
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/lounge${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const setName = (token, nickname) => call('PUT', '/nickname', token, { nickname });
  const seenBy = async (token) => (await call('GET', '/games/golden-dragon/messages', token)).body;

  // Without one, the lounge works as before.
  const sent = (await call('POST', '/games/golden-dragon/messages', kay, { body: 'hello' })).body.message;
  assert.equal((await seenBy(mel)).messages[0].senderName, 'Kay Realname');

  // With one, the real name is gone from everything other players get, older messages too.
  assert.deepEqual((await setName(kay, '  Lady   Luck ')).body, { success: true, nickname: 'Lady Luck', realName: 'Kay Realname', maxLength: 20 });
  const seen = await seenBy(mel);
  assert.equal(seen.messages[0].senderName, 'Lady Luck');
  assert.ok(!JSON.stringify(seen).includes('Realname'));
  assert.ok(!JSON.stringify((await call('GET', `/games/golden-dragon/messages?after=${sent.id - 1}`, mel)).body).includes('Realname'));

  // Nobody can take another player's nickname or name, or a staff name.
  for (const taken of ['lady luck', 'Kay Realname', 'boss person', 'IT-nick']) assert.equal((await setName(mel, taken)).status, 409, taken);
  for (const wrong of ['ab', 'Admin', 'call 2125550601', 5, undefined]) assert.equal((await setName(mel, wrong)).status, 400, String(wrong));
  assert.equal((await call('GET', '/nickname', waiting)).status, 403);
  await setName(waiting, 'Early Bird');
  assert.equal((await one('SELECT lounge_nickname AS n FROM applications WHERE phone = ? AND game_room_id = 1', [phones[2]])).n, null);

  // Staff see both names on a report and can remove the nickname.
  await call('POST', `/messages/${sent.id}/report`, mel, {});
  const { reports } = (await call('GET', '/reports', staff)).body;
  assert.deepEqual([reports[0].senderName, reports[0].senderNickname, reports[0].reportCount], ['Kay Realname', 'Lady Luck', 1]);
  assert.equal((await call('DELETE', `/nicknames/${phones[0]}`, kay)).status, 403);
  assert.equal((await call('DELETE', `/nicknames/${phones[0]}`, staff)).status, 200);
  assert.equal((await call('DELETE', `/nicknames/${phones[0]}`, staff)).status, 404);
  assert.equal((await seenBy(mel)).messages[0].senderName, 'Kay Realname');

  // A player can go back to their real name, and the nickname is free again.
  assert.equal((await setName(kay, 'Lady Luck')).status, 200);
  assert.equal((await setName(kay, '')).body.nickname, '');
  assert.equal((await setName(mel, 'Lady Luck')).status, 200);

  // ---------- The players' group chat (P4P Chat) ----------
  const GROUP = '/games/group-chat/messages';
  assert.equal((await call('GET', GROUP, mel)).status, 403, 'off in a game room until it is switched on');
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'group_chat', 1), (1, 'game_lounge', 0) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)");
  require('./roomFeatures').forgetFeatures?.();
  await db.query('UPDATE applications SET lounge_nickname = NULL WHERE phone IN (?)', [phones]);
  assert.equal((await call('GET', '/games/golden-dragon/messages', mel)).status, 403, 'its own switch, not the one of the lounge');
  await new Promise((resolve) => { setTimeout(resolve, 3100); }); // one message in 3 seconds
  const words = (await call('POST', GROUP, kay, { body: 'hi all' })).body.message;
  const group = (await call('GET', GROUP, mel)).body;
  assert.deepEqual(group.messages.map((m) => [m.senderName, m.own, m.body, m.image, m.photo]), [['Kay', false, 'hi all', null, null]], 'first names only');
  for (const secret of ['Realname', phones[0], 'image_key', 'customer_phone']) assert.ok(!JSON.stringify(group).includes(secret), secret);
  assert.equal((await call('GET', GROUP, waiting)).body.messages?.length || 0, 0, 'only approved players read it');
  assert.equal((await call('POST', GROUP, waiting, { body: 'let me in' })).status, 403);

  // A photo, with words; seen by the room's players, not by others.
  const url = `http://127.0.0.1:${server.address().port}/api/lounge`;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const sendPhoto = async (token, data, headers = {}, game = 'group-chat') => fetch(`${url}/games/${game}/messages`, {
    method: 'POST', body: data, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png', 'X-Image-Width': '1', 'X-Image-Height': '1', ...headers },
  });
  assert.equal((await sendPhoto(mel, Buffer.from('not a picture'))).status, 400);
  const photo = await sendPhoto(mel, png, { 'X-Caption': encodeURIComponent('look 👋') });
  assert.equal(photo.status, 201);
  const { message } = await photo.json();
  assert.deepEqual([message.body, message.image], ['look 👋', { width: 1, height: 1 }]);
  const look = (token, path) => fetch(`${url}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const seenPhoto = await look(kay, `/messages/${message.id}/image`);
  assert.deepEqual([seenPhoto.status, seenPhoto.headers.get('content-type'), Buffer.from(await seenPhoto.arrayBuffer()).equals(png)], [200, 'image/png', true]);
  assert.equal((await look(waiting, `/messages/${message.id}/image`)).status, 403);
  assert.equal((await look(signCustomerToken(phones[0], 2), `/messages/${message.id}/image`)).status, 401, 'not with a sign-in to another room');
  assert.equal((await look(kay, `/messages/${words.id}/image`)).status, 404);
  assert.equal((await look(kay, `/messages/${words.id}/photo`)).status, 404, 'no profile picture');
  assert.equal((await look(staff, `/reports/${message.id}/image`)).status, 404, 'staff see only what was reported');

  // Reported: the staff hear of it once, see the photo, and removing it deletes the file.
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'lounge-report:%'");
  assert.equal((await call('POST', `/messages/${message.id}/report`, kay, {})).status, 201);
  assert.equal((await call('POST', `/messages/${message.id}/report`, kay, {})).status, 201);
  const told = await one("SELECT COUNT(DISTINCT event_key) AS n, MAX(title) AS title FROM notifications WHERE event_key LIKE 'lounge-report:%'");
  assert.deepEqual([Number(told.n), told.title], [1, 'P4P Chat photo reported']);
  const [reported] = (await call('GET', '/reports', staff)).body.reports;
  assert.deepEqual([reported.game, reported.hasImage, reported.senderName], ['group-chat', true, 'Mel Othername']);
  assert.equal((await look(staff, `/reports/${message.id}/image`)).status, 200);
  assert.equal((await look(kay, `/reports/${message.id}/image`)).status, 403);
  const { image_key: key } = await one('SELECT image_key FROM lounge_messages WHERE id = ?', [message.id]);
  const { readFeedImage } = require('./services/feedImageStorage');
  assert.ok(await readFeedImage(key));
  assert.equal((await call('POST', `/reports/${message.id}/resolve`, staff, { action: 'remove_and_block' })).status, 200);
  assert.equal(await readFeedImage(key).catch(() => null) || null, null);
  assert.equal((await look(kay, `/messages/${message.id}/image`)).status, 404);
  assert.match((await call('GET', GROUP, mel)).body.postBlockedReason, /blocked/);

  // Photos go after 30 days, words stay.
  await db.query('DELETE FROM lounge_bans');
  const old = await (async () => { await new Promise((r) => { setTimeout(r, 3100); }); return (await (await sendPhoto(mel, png)).json()).message; })();
  await db.query('UPDATE lounge_messages SET created_at = DATE_SUB(NOW(), INTERVAL 31 DAY) WHERE id IN (?)', [[old.id, words.id]]);
  assert.equal(await require('./gameLounge').removeOldPhotos(), 1);
  assert.deepEqual((await call('GET', GROUP, kay)).body.messages.map((m) => m.body), ['hi all']);
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'lounge-report:%'");
  await db.query("DELETE FROM game_room_features WHERE feature_key IN ('group_chat', 'game_lounge')");
});

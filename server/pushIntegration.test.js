// End to end on a real database: only runs with PUSH_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated. Nothing leaves this computer: `send` only writes down.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PUSH_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Phone notifications, from the switch to the message', { skip: !ready && 'needs PUSH_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'push-integration-secret';
  const webPush = require('./webPush');
  const keys = webPush.createKeys();
  Object.assign(process.env, { PUSH_PUBLIC_KEY: keys.publicKey, PUSH_PRIVATE_KEY: keys.privateKey });
  const welcomed = [];
  webPush.send = async (to) => { welcomed.push(to.endpoint.split('/').at(-1)); return 'sent'; };
  const db = require('./db');
  const { app } = require('./index');
  const { signCustomerToken } = require('./auth');
  const { createSignupSession, verifySignupOtp } = require('./signupService');
  const { createNotification } = require('./notificationService');
  const { processPush } = require('./pushNotifications');
  const { DEFAULTS } = require('./promos');
  const { missionDayString, toEasternWallTime } = require('./easternTime');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  for (const table of ['push_subscriptions', 'push_log', 'promo_awards', 'promo_settings', 'promo_runs', 'customer_login_days', 'support_messages']) await db.query(`DELETE FROM ${table}`);
  await db.query("DELETE FROM notifications WHERE recipient_role = 'customer'");
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const [ana, ben] = ['12125550301', '12125550302'];
  for (const phone of [ana, ben]) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode: room.room_code, name: 'Push Test', phone, email: `p${phone}@example.test`, password: 'TestOnly123', playerMobileId: `M-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const call = async (method, path, phone, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(phone && { Authorization: `Bearer ${signCustomerToken(phone, 1)}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const device = (name) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: webPush.createKeys().publicKey, auth: Buffer.alloc(16, 7).toString('base64url') });
  let sent = [];
  const send = async (to, message) => { sent.push({ to: to.endpoint.split('/').at(-1), ...message }); return to.endpoint.endsWith('gone') ? 'gone' : 'sent'; };
  // Each round starts with an empty list and returns what was sent.
  const round = async (now) => { sent = []; await processPush({ now, send }); return sent; };
  const noon = new Date('2026-12-28T18:30:00Z'); // Monday 1:30 PM Eastern
  const night = new Date('2026-12-29T05:00:00Z');
  const notice = (phone, eventKey, more = {}) => createNotification({ recipientRole: 'customer', recipientId: phone, gameRoomId: 1, title: 'T', message: 'M', eventKey, actionUrl: '/customer/cashback', ...more });

  // ---------- The switch ----------
  assert.equal((await call('GET', '/push')).status, 401);
  assert.equal((await call('GET', '/push', ana)).body.key, keys.publicKey);
  const phone1 = device('ana1');
  assert.equal((await call('PUT', '/push', ana, { ...phone1, promos: true, endpoint: 'https://127.0.0.1/x' })).status, 400);
  assert.equal((await call('PUT', '/push', ana, { ...phone1, promos: true })).status, 200);
  assert.equal((await call('PUT', '/push', ben, { ...device('ben1'), promos: false })).status, 200);
  assert.deepEqual(welcomed, ['ana1', 'ben1'], 'the first message says that it works');
  assert.deepEqual((await call('POST', '/push/check', ana, phone1)).body, { success: true, on: true, promos: true });
  assert.equal((await call('POST', '/push/check', ben, phone1)).body.on, false, 'another player on the same device');

  // ---------- The player's own notices ----------
  await notice(ana, 'cashback:points:1');
  assert.deepEqual(await round(noon), [{ to: 'ana1', title: 'T', body: 'M', url: '/customer/cashback', tag: sent[0]?.tag }]);
  assert.deepEqual(await round(noon), [], 'once only');
  await notice(ana, 'mission-credited:1');
  await notice(ana, 'tier-change:1');
  await notice(ana, 'daily-reward:1');
  assert.deepEqual(await round(night), [], 'waits for the morning');
  await notice(ben, 'game-credit:1:completed', { message: 'secret' });
  assert.deepEqual((await round(night)).map(({ to, body }) => [to, body]), [['ben1', 'Tap to see it in Play4Perks.']], 'an answer is sent at night');
  assert.deepEqual((await round(noon)).map(({ title }) => title), ['2 new updates for you']);
  const read = await notice(ana, 'cashback:points:2');
  await db.query('UPDATE notifications SET read_at = NOW() WHERE id = ?', [read.id]);
  assert.deepEqual(await round(noon), [], 'already read in the app');

  // ---------- Signed out, and a phone that is gone ----------
  await call('POST', '/push/pause', ana, phone1);
  await notice(ana, 'cashback:points:3');
  assert.deepEqual(await round(noon), []);
  assert.equal((await call('POST', '/push/check', ana, phone1)).body.on, true);
  await call('PUT', '/push', ana, { ...device('gone'), promos: false });
  await db.query('UPDATE push_subscriptions SET created_at = NOW() - INTERVAL 1 HOUR');
  await notice(ana, 'cashback:points:4');
  assert.equal((await round(noon)).length, 2);
  assert.equal(await one("SELECT id FROM push_subscriptions WHERE endpoint LIKE '%gone'"), undefined);

  // ---------- Chat: that there is a reply, never its words ----------
  await db.query("INSERT INTO support_messages (customer_phone, sender_role, sender_name, body, game_room_id, created_at) VALUES (?, 'supervisor', 'Staff', 'private words', 1, NOW() - INTERVAL 20 SECOND)", [ben]);
  assert.deepEqual((await round(noon)).map(({ to, title, url }) => [to, title, url]), [['ben1', 'New message from our team 💬', '/customer/chat']]);
  assert.deepEqual(await round(noon), []);

  // ---------- Promos: only for players who want them, when switched on and when the hour starts ----------
  const switchOn = async (kind, rules, minutesAgo, now = noon) => {
    const [run] = await db.query('INSERT INTO promo_runs (game_room_id, kind, started_at, started_by, versions) VALUES (1, ?, ?, ?, ?)', [kind, toEasternWallTime(new Date(now - minutesAgo * 60000).toISOString()), 'IT', '[]']);
    await db.query('INSERT INTO promo_settings (game_room_id, kind, enabled, rules, run_id, updated_by) VALUES (1, ?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE enabled = 1, rules = VALUES(rules), run_id = VALUES(run_id)', [kind, JSON.stringify(rules), run.insertId, 'IT']);
    return run.insertId;
  };
  const first = await switchOn('first_players', DEFAULTS.first_players, 0.5);
  assert.deepEqual(await round(noon), [], 'time to undo a mistake');
  await db.query('UPDATE promo_runs SET started_at = started_at - INTERVAL 1 MINUTE WHERE id = ?', [first]);
  assert.deepEqual((await round(noon)).map(({ to, url }) => [to, url]), [['ana1', '/customer/promos']]);
  assert.deepEqual(await round(noon), []);
  await db.query('UPDATE promo_runs SET ended_at = started_at WHERE id = ?', [first]);
  await switchOn('first_players', DEFAULTS.first_players, 2);
  assert.deepEqual(await round(noon), [], 'off and on again within the hour');

  const hour = { ...DEFAULTS.happy_hour, days: [1], fromHour: 13, toHour: 14 };
  await switchOn('happy_hour', hour, 60 * 24);
  const atOne = new Date('2026-12-28T18:01:00Z');
  assert.deepEqual(await round(new Date('2026-12-28T17:55:00Z')).then((list) => list.filter((item) => item.tag === 'promo-happy_hour')), []);
  assert.deepEqual((await round(atOne)).map(({ title }) => title), ['Happy hour is on now 🎉']);
  assert.deepEqual(await round(atOne), []);
  await switchOn('happy_hour', hour, 2, noon);
  await db.query("DELETE FROM push_log WHERE push_key LIKE 'promo:%'");
  assert.deepEqual((await round(noon)).filter((item) => item.tag === 'promo-happy_hour').length, 1, 'switched on during its hour: one message');
  assert.deepEqual(await round(noon), []);
  await db.query('UPDATE promo_settings SET enabled = 0');

  // ---------- Daily missions: at noon, to those who have not been in the app ----------
  const midday = new Date('2026-12-28T17:10:00Z');
  await db.query("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) SELECT 'IT mission', 'x', 'Login Streak', 1, 5, 'Active', 1 WHERE NOT EXISTS (SELECT 1 FROM daily_missions WHERE game_room_id = 1 AND status = 'Active' AND deleted_at IS NULL)");
  await db.query("DELETE FROM push_log WHERE push_key LIKE 'missions:%'");
  assert.deepEqual((await round(midday)).map(({ to, url }) => [to, url]), [['ana1', '/customer/missions']]);
  assert.deepEqual(await round(midday), []);
  await db.query("DELETE FROM push_log WHERE push_key LIKE 'missions:%'");
  await db.query('INSERT INTO customer_login_days (phone, activity_date, game_room_id) VALUES (?, ?, 1)', [ana, missionDayString(midday)]);
  assert.deepEqual(await round(midday), [], 'was in the app today');

  // ---------- Off, the Perk Pass, and the player's own links ----------
  const pass = (await call('GET', '/customer/perk-pass', ana)).body;
  assert.match(pass.code, /^[A-Z0-9]{7}$/);
  assert.deepEqual([pass.roomCode, (await call('GET', '/customer/perk-pass', ana)).body.code], [String(room.room_code), pass.code]);
  await call('POST', '/push/off', ana, phone1);
  assert.equal((await one('SELECT COUNT(*) AS n FROM push_subscriptions WHERE phone = ?', [ana])).n, 0);
  assert.deepEqual((await call('PUT', '/customer/social-links', ana, { facebook: 'Ana P', instagram: '@ana.p', telegram: '' })).body.links, { facebook: 'Ana P', instagram: 'ana.p', telegram: '' });
  assert.equal((await one('SELECT instagram FROM applications WHERE phone = ? AND game_room_id = 1', [ana])).instagram, 'ana.p');
});

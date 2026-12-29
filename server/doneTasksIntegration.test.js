// End to end on a real database: only runs with DONE_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.DONE_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test("a supervisor's alert is read once its task is done, and not before", { skip: !ready && 'needs DONE_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'done-tasks-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  const { signSupervisorToken } = require('./auth');
  const { notifySupervisors } = require('./notificationService');
  const conn = await db.getConnection();
  // Rows of many features without the players and rounds around them.
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  const tables = ['notifications', 'game_credit_requests', 'game_account_requests', 'birthday_verifications', 'birthday_freeplay_grants', 'referrals', 'feed_posts', 'feed_comments', 'feed_reports', 'promo_awards'];
  for (const table of tables) await conn.query(`DELETE FROM ${table}`);
  await conn.query("DELETE FROM applications WHERE phone LIKE '1212555070%'");
  await conn.query("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7700077') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const supervisor = async (name, room) => {
    await conn.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES (?, ?, 'x', ?, ?, 1) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    const [[{ id }]] = await conn.query('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id, username: name, name, gameRoomId: room });
  };
  const [first, second, elsewhere] = [await supervisor('it-done-1', 1), await supervisor('it-done-2', 1), await supervisor('it-done-3', 77)];
  // Fills every column that must have a value, so the test does not depend on the rest of a table.
  const add = async (table, values) => {
    const [columns] = await conn.query(`SHOW COLUMNS FROM ${table}`);
    const row = { ...values };
    for (const { Field: field, Type: type, Null: optional, Default: preset, Extra: extra } of columns) {
      if (field in row || optional === 'YES' || preset !== null || /auto_increment|GENERATED/i.test(extra)) continue;
      row[field] = /int|decimal/.test(type) ? 1 : /date|time/.test(type) ? '2026-12-29' : /^enum\('([^']*)/.test(type) ? /^enum\('([^']*)/.exec(type)[1] : 'x';
    }
    const [result] = await conn.query(`INSERT INTO ${table} SET ?`, [row]);
    return result.insertId;
  };
  const room = { game_room_id: 1 };
  const phone = '12125550701';
  await add('applications', { ...room, phone, name: 'Done Test', email: 'done@example.test', status: 'pending_review' });
  await add('applications', { game_room_id: 77, phone, name: 'Done Test', email: 'done@example.test', status: 'pending_review' });
  const claim = await add('game_credit_requests', { ...room, customer_phone: phone, status: 'pending' });
  const account = await add('game_account_requests', { ...room, customer_phone: phone, status: 'pending' });
  const verification = await add('birthday_verifications', { ...room, customer_phone: phone, status: 'pending' });
  const grants = [await add('birthday_freeplay_grants', { ...room, customer_phone: phone, birthday_date: '2026-12-29', status: 'pending' }),
    await add('birthday_freeplay_grants', { ...room, customer_phone: '12125550702', birthday_date: '2026-12-29', status: 'pending' })];
  const referral = await add('referrals', { ...room, friend_phone: phone, inviter_phone: '12125550703', status: 'waiting', qualified_at_utc: '2026-12-29 10:00:00' });
  const post = await add('feed_posts', { ...room, author_role: 'customer', author_id: phone, body: 'x', status: 'pending' });
  const seen = await add('feed_posts', { ...room, author_role: 'customer', author_id: phone, body: 'x', status: 'approved' });
  const comment = await add('feed_comments', { ...room, post_id: seen, author_role: 'customer', author_id: phone, body: 'x' });
  for (const [type, id] of [['post', seen], ['comment', comment]]) await add('feed_reports', { target_type: type, target_id: id, reporter_key: 'customer:1' });
  await add('promo_awards', { ...room, run_id: 501, phone, status: 'waiting' });

  const tell = (title, metadata, eventKey = `it:${title}`) => notifySupervisors({ connection: conn, gameRoomId: 1, title, message: 'x', eventKey, actionUrl: '/supervisor', metadata });
  await tell('old signup', { kind: 'signup', phone, superseded: true });
  await tell('signup', { kind: 'signup', phone });
  await tell('details', { kind: 'player_details', phone });
  await tell('claim', { kind: 'game_credit', requestId: claim });
  await tell('account', { kind: 'game_account', requestId: account });
  await tell('id', { kind: 'birthday_id', phone });
  await tell('birthdays', { kind: 'birthday_freeplay_day', date: '2026-12-29' });
  await tell('referral', { kind: 'referral', referralId: referral });
  await tell('post', { kind: 'feed_pending', postId: post });
  await tell('post report', { kind: 'feed_report', targetType: 'post', targetId: seen });
  await tell('comment report', { kind: 'feed_report', targetType: 'comment', targetId: comment });
  await tell('promo', { kind: 'promo' }, 'promo-approve:501:2026-12-29');
  // These only tell something: they stay until someone reads them.
  await tell('promo finished', { kind: 'promo' }, 'promo-done:501');
  await tell('player left', { kind: 'player_left' });
  await notifySupervisors({ connection: conn, gameRoomId: 77, title: 'other room', message: 'x', eventKey: 'it:other', actionUrl: '/supervisor', metadata: { kind: 'signup', phone } });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    conn.release();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  });
  const unread = async (token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    const titles = body.notifications.filter((item) => !item.readAt).map((item) => item.title).sort();
    assert.equal(body.unreadCount, titles.length);
    return titles;
  };

  let open = ['signup', 'details', 'claim', 'account', 'id', 'birthdays', 'referral', 'post', 'post report', 'comment report', 'promo', 'promo finished', 'player left'];
  const check = async (why) => { assert.deepEqual(await unread(first), [...open].sort(), why); };
  await check('nothing done yet: only the replaced sign-up is read');

  // Done from the menu, never from the alert.
  const steps = [
    [['claim'], "UPDATE game_credit_requests SET status = 'cancelled'"],
    [['account'], "UPDATE game_account_requests SET status = 'completed'"],
    [['id'], "UPDATE birthday_verifications SET status = 'approved'"],
    [[], `UPDATE birthday_freeplay_grants SET status = 'given' WHERE id = ${grants[0]}`], // one of two birthdays
    [['birthdays'], "UPDATE birthday_freeplay_grants SET status = 'given'"],
    [['referral'], "UPDATE referrals SET status = 'rewarded'"],
    [['post'], `UPDATE feed_posts SET status = 'declined' WHERE id = ${post}`],
    [['post report'], "UPDATE feed_reports SET resolved_at = NOW() WHERE target_type = 'post'"],
    [['comment report'], "UPDATE feed_reports SET resolved_at = NOW() WHERE target_type = 'comment'"],
    [['promo'], "UPDATE promo_awards SET status = 'given'"],
    [['signup', 'details'], "UPDATE applications SET status = 'approved' WHERE game_room_id = 1 AND phone LIKE '1212555070%'"],
  ];
  for (const [gone, sql] of steps) {
    await conn.query(sql);
    open = open.filter((title) => !gone.includes(title));
    await check(sql);
  }
  assert.deepEqual(open, ['promo finished', 'player left']);
  // A colleague's bell is clear too; another room's is untouched, although it is the same player.
  assert.deepEqual(await unread(second), ['player left', 'promo finished']);
  assert.deepEqual(await unread(elsewhere), ['other room']);
  assert.ok(verification);
});

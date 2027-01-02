// The 30-day rule end to end on a real database: only runs with DISABLED_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.DISABLED_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Thirty days without a load: only the messenger, until a new load', { skip: !ready && 'needs DISABLED_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'disabled-integration-secret';
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { warnPlayers } = require('./disabledAccounts');
  const { accountOf, keepClock } = require('./disableRule');
  const { toEasternWallTime } = require('./easternTime');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const [OLD, NEW, NEVER, LATE] = ['12125550831', '12125550832', '12125550833', '12125550834'];
  const phones = [OLD, NEW, NEVER, LATE];
  const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const clean = async () => {
    for (const [table, column] of [['game_credit_requests', 'customer_phone'], ['support_messages', 'customer_phone'], ['customer_login_days', 'phone'], ['customer_usage', 'phone'], ['payfe_transactions', 'phone'], ['payfe_past_deposits', 'phone'], ['transactions', 'phone'],
      ['player_room_exits', 'phone'], ['manual_points', 'phone'], ['bonus_unlocks', 'phone'], ['applications', 'phone'], ['customers', 'phone'], ['notifications', 'recipient_id']]) await run(`DELETE FROM ${table} WHERE ${column} IN (?)`, [phones]);
    await run('DELETE FROM game_room_payfe_rewards WHERE game_room_id IN (80, 81)');
    await run('DELETE FROM game_room_features WHERE game_room_id IN (80, 81)');
  };
  await clean();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (80, 'Thirty Room', '8080808'), (81, 'No PayFe Room', '8181818') ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1");
  await run("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (80, 1, '2026-01-01', 'it')");
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) SELECT r.id, k.feature_key, 1 FROM game_rooms r JOIN (SELECT 'daily_missions' AS feature_key UNION SELECT 'daily_spin' UNION SELECT 'cashback' UNION SELECT 'referrals' UNION SELECT 'promos' UNION SELECT 'birthday_freeplay') k WHERE r.id IN (80, 81)");
  const join = (phone, room, days, status = 'approved') => run(
    "INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, player_id, status, submitted_at, signed_up_at_utc) VALUES (?, ?, 'it', 'Test Player', 'it@example.test', 'M-1', 1234567, ?, NOW() - INTERVAL ? DAY, ?)",
    [phone, room, status, days, daysAgo(days)]);
  for (const phone of phones) await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
  await join(OLD, 80, 90); await join(OLD, 81, 90); await join(NEW, 80, 90); await join(NEVER, 80, 29); await join(LATE, 80, 5, 'pending_review');
  let count = 0;
  const load = async (phone, days, { kind = 'payment', status = 'Completed', refundOf = null, type = 'send', gr = '8080808' } = {}) => {
    const id = `it-30-${process.pid}-${count += 1}`; const at = daysAgo(days);
    await run(`INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, refund_of_reference_id, transaction_status, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd)
      VALUES (?, ?, 80, ?, ?, ?, ?, ?, ?, ?, ?, 5)`, [id, id, phone, type, kind, refundOf, status, gr, at, toEasternWallTime(`${at.replace(' ', 'T')}Z`)]);
    return id;
  };
  await load(OLD, 31); await load(NEW, 29);

  const staff = async (name, role = {}) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', 'Staff', ?, 1, ?) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, role.room || 80, role.master || 0]);
    const [row] = await run('SELECT id FROM supervisors WHERE username = ?', [name]);
    return signSupervisorToken({ id: row.id, username: name, name: 'Staff', gameRoomId: role.room || 80 });
  };
  const [master, plain, elsewhere] = [await staff('it-30-master', { master: 1 }), await staff('it-30-plain'), await staff('it-30-other', { master: 1, room: 81 })];
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const [old, fresh, never] = [OLD, NEW, NEVER].map((phone) => signCustomerToken(phone, 80));
  const disabled = async (token) => Boolean((await call('GET', '/auth/session', token)).body.disabled);

  assert.deepEqual([await disabled(old), await disabled(fresh), await disabled(never)], [true, false, false]);
  assert.equal(await disabled(signCustomerToken(OLD, 81)), false, 'each room counts on its own, and only where PayFe counts');

  // Closed on the server, whatever the address looks like.
  for (const [method, path] of [['GET', '/customer/missions'], ['GET', '/customer/profile'], ['PUT', '/customer/profile'], ['GET', '/customer/transactions'], ['GET', '/notifications'], ['GET', '/game-credit/config'],
    ['GET', '/cashback/me'], ['GET', '/spin/me'], ['POST', '/spin'], ['GET', '/promos/me'], ['GET', '/referrals/me'], ['GET', '/birthday/me'], ['GET', '/banners'], ['GET', '/games/order'],
    ['GET', '/feed/posts'], ['GET', '/lounge/games/golden-dragon/messages'], ['GET', '/Customer/Missions?x=/api/support'], ['GET', '/customer/missions/?/api/push'], ['GET', '/tier-thresholds'], ['POST', '/auth/change-password'],
    ['GET', '/customer/phone-change'], ['POST', '/customer/phone-change'], ['PUT', '/customer/details'], ['GET', '/customer/perk-pass'], ['GET', '/game-accounts/me'], ['POST', '/game-accounts/me/requests'], ['GET', '/game-accounts/me']]) {
    const answer = await call(method, path, old, method === 'GET' ? undefined : {});
    assert.deepEqual([path, answer.status, answer.body?.code], [path, 403, 'ACCOUNT_DISABLED']);
  }
  // Open: the sorry page, the messenger and the other rooms. Signing in there earns nothing.
  const session = (await call('GET', '/customer/session', old)).body;
  assert.deepEqual([session.disabled, session.gameRooms.length, 'pointsBalance' in session, 'usage' in session], [true, 2, false, false]);
  assert.ok(session.lastLoadAt.startsWith(daysAgo(31).slice(0, 10)));
  assert.equal((await call('POST', '/support/conversations/me/messages', old, { message: 'How do I load?' })).status, 201);
  // A form the staff send in the chat can be answered there, and the login they send back can be read.
  await run("INSERT INTO support_messages (game_room_id, customer_phone, sender_role, sender_name, body, request_card) VALUES (80, ?, 'supervisor', 'Staff', 'Please fill this in', 'lost')", [OLD]);
  const [form] = await run("SELECT id FROM support_messages WHERE customer_phone = ? AND request_card = 'lost'", [OLD]);
  const sent = await call('POST', `/game-accounts/me/chat-forms/${form.id}`, old, { game: 'Golden Dragon', needs: ['lost_id'] });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.deepEqual((await call('GET', '/game-accounts/me/logins', old)).body.logins, []);
  assert.equal((await call('GET', '/game-accounts/me/requests/999999/password', old)).body.code, 'NOT_FOUND');
  assert.equal((await call('GET', '/support/conversations', plain)).body.conversations.length, 1);
  assert.equal((await call('POST', '/customer/game-rooms/80/switch', old)).status, 200);
  assert.equal((await run('SELECT COUNT(*) AS total FROM customer_login_days WHERE phone = ?', [OLD]))[0].total, 0);

  // Points can be claimed, by the same rules as everybody's ($25 loaded first), and that opens nothing else.
  await run('REPLACE INTO game_credit_settings (game_room_id, points_per_dollar, claim_day) VALUES (80, 100, NULL)');
  await run('INSERT INTO game_credit_options (game_room_id, amount_dollars, is_active) VALUES (80, 5, 1) ON DUPLICATE KEY UPDATE is_active = 1');
  await run("INSERT INTO manual_points (game_room_id, phone, points, note, given_by, request_key) VALUES (80, ?, 900, '', 'it', UUID())", [OLD]);
  const mine = await call('GET', '/game-credit/me', old);
  assert.deepEqual([mine.status, mine.body.points.available, (await call('GET', '/bonus/me', old)).status], [200, 900, 200]);
  const claim = () => call('POST', '/game-credit/me/requests', old, { amount: 5, game: mine.body.games[0], gameUsername: 'M-665-778-889' });
  const [amount] = mine.body.options.filter((option) => option.amount === 5);
  assert.ok(amount, 'the $5 claim is offered');
  const early = await claim();
  assert.equal(early.status, 403, JSON.stringify(early.body));
  await run("INSERT INTO bonus_unlocks (phone, game_room_id, unlocked_by) VALUES (?, 80, 'it')", [OLD]);
  const claimed = await claim();
  assert.deepEqual([claimed.status, claimed.body.points?.available], [201, 400], JSON.stringify(claimed.body));
  assert.equal((await call('POST', `/game-credit/me/requests/${claimed.body.request.id}/cancel`, old)).status, 200);
  assert.equal(await disabled(old), true);

  // Nothing but a completed deposit to this room opens it.
  await load(OLD, 0, { status: 'Pending' }); await load(OLD, 0, { status: 'Failed' }); await load(OLD, 0, { type: 'receive' }); await load(OLD, 0, { gr: '' });
  assert.equal(await disabled(old), true);
  const paid = await load(OLD, 0);
  assert.equal(await disabled(old), false, 'a load opens it at once');
  assert.equal((await call('GET', '/customer/missions', old)).status, 200);
  await load(OLD, 0, { kind: 'refund', refundOf: paid });
  assert.equal(await disabled(old), true, 'a refunded load does not count');

  // Leaving the room and joining again gives no new 30 days.
  assert.equal((await call('POST', '/customer/game-rooms/80/leave', old)).status, 200);
  await run("UPDATE applications SET status = 'pending_review', left_at = NULL, submitted_at = NOW(), signed_up_at_utc = UTC_TIMESTAMP() WHERE phone = ? AND game_room_id = 80", [OLD]);
  await keepClock(db, OLD, 80);
  await run("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = 80", [OLD]);
  assert.equal(await disabled(old), true);
  // The first 30 days count from the sign-up, not from the approval.
  assert.equal((await call('POST', `/internal/customers/${LATE}/status`, plain, { status: 'approved' })).status, 200);
  assert.equal(Math.round((Date.parse((await accountOf(LATE, 80)).disablesAt) - Date.now()) / 86400000), 25);

  // The warnings: 7 days and 1 day before, and when it happens; each once.
  await warnPlayers(); await warnPlayers();
  const told = async (phone) => (await run("SELECT title FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND event_key LIKE 'account-%' ORDER BY id", [phone])).map((row) => row.title);
  assert.deepEqual([await told(OLD), await told(NEW), await told(NEVER), await told(LATE)], [['Your account is disabled'], ['Load today to keep your account'], ['Load today to keep your account'], []]);
  await warnPlayers(new Date(Date.now() + 20 * 86400000));
  assert.deepEqual(await told(LATE), ['Load within 5 days to keep your account']);

  // Staff: in a list of their own, and in none of the numbers.
  const list = async (query = '') => (await call('GET', `/supervisor/customers${query}`, plain)).body.customers;
  assert.deepEqual((await list()).filter((player) => player.disabled).map((player) => player.phone), [OLD]);
  assert.deepEqual((await list('?status=disabled')).map((player) => player.phone), [OLD]);
  assert.equal((await list('?status=approved')).some((player) => player.phone === OLD), false);
  assert.equal((await call('GET', '/review/applications?status=approved', plain)).body.applications.find((item) => item.phone === OLD).disabled, true);

  // By hand: only a master account of this room.
  const open = (token, phone = OLD) => call('POST', `/supervisor/players/${phone}/open`, token);
  assert.deepEqual([(await open(old)).status, (await open(plain)).body.code, (await open(elsewhere, NEVER)).status, (await open(master, NEW)).body.code], [403, 'MASTER_ONLY', 404, 'NOT_DISABLED']);
  assert.equal((await open(master)).body.disabled, false);
  assert.equal(await disabled(old), false);
  assert.equal((await run("SELECT COUNT(*) AS total FROM audit_logs WHERE action = 'account_opened' AND target_id = ?", [OLD]))[0].total > 0, true);
  // The bell no longer says the account is disabled, and still says that it is open again.
  const unread = (await call('GET', '/notifications?unreadOnly=true', old)).body.notifications.map((item) => item.title);
  assert.deepEqual([unread.includes('Your account is disabled'), unread.includes('Your account is open again')], [false, true]);
  // A warning that still holds stays.
  assert.ok((await call('GET', '/notifications?unreadOnly=true', fresh)).body.notifications.some((item) => item.title === 'Load today to keep your account'));
  await run('UPDATE account_clocks SET opened_at_utc = ? WHERE phone = ?', [daysAgo(30), OLD]);
  assert.equal(await disabled(old), true, 'it gives 30 days, not for good');

  // Switched off for the room: nobody is disabled.
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (80, 'disable_inactive', 0)");
  assert.equal(await disabled(old), false);
});

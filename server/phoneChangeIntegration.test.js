// End to end on a real database: only runs with PHONE_IT=1, NODE_ENV=test and a database named
// *_test that has been migrated. No text message is sent: Twilio is replaced.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PHONE_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('A player changes their phone number and keeps everything', { skip: !ready && 'needs PHONE_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'phone-change-integration-secret';
  const db = require('./db');
  const twilio = require('./services/twilioService');
  const texts = [];
  twilio.startOtpVerification = async (phone) => { texts.push(phone); return { ok: true }; };
  twilio.checkOtpVerification = async (phone, code) => ({ ok: code === '246810' });
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken, signBasicUserToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState, updateCustomerPassword } = require('./signupService');
  const { phoneTables, NOT_PLAYERS } = require('./phoneChange');
  const { clearDoneTasks } = require('./doneTasks');
  const { applyPayfeRewards } = require('./payfeRewards');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  const withoutChecks = async (work) => {
    const conn = await db.getConnection();
    try { await conn.query('SET FOREIGN_KEY_CHECKS = 0'); return await work(conn); } finally { await conn.query('SET FOREIGN_KEY_CHECKS = 1'); conn.release(); }
  };
  const clean = () => withoutChecks(async (conn) => {
    for (const { tableName } of await phoneTables(conn)) await conn.query('DELETE FROM ??', [tableName]);
    for (const table of ['player_phone_changes', 'notifications', 'audit_logs', 'feed_likes', 'feed_fires', 'feed_comments', 'feed_images', 'feed_posts', 'feed_seen', 'signup_problems', 'game_room_payfe_rewards']) await conn.query('DELETE FROM ??', [table]);
  });
  await clean();
  await resetSignupState();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const staff = async (name, room) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master) VALUES (?, ?, 'x', ?, ?, 1, 0) ON DUPLICATE KEY UPDATE is_active = 1", [name, `${name}@example.test`, name, room]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id, token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const [here, there] = [await staff('it-phone-here', 1), await staff('it-phone-there', 77)];
  await run("INSERT INTO basic_users (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-phone-basic', 'it-phone-basic@example.test', 'x', 'Basic', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const basic = signBasicUserToken({ id: (await one("SELECT id FROM basic_users WHERE username = 'it-phone-basic'")).id, username: 'it-phone-basic', name: 'Basic', gameRoomId: 1 });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await clean();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const signUp = async (phone, name) => {
    const made = await createSignupSession({ roomCode, name, phone, email: `p${phone.slice(-4)}@example.test`, password: 'TestOnly123', playerMobileId: 'M-1' });
    if (made.success) assert.equal((await verifySignupOtp(phone, made.otpCode)).success, true);
    return made;
  };
  const [OLD, NEW, OTHER] = ['12125550821', '12125550822', '12125550823'];
  await signUp(OLD, 'Mover');
  await signUp(OTHER, 'Other');
  await run("INSERT INTO applications (phone, game_room_id, profile_id, name, email, player_mobile_id, status, submitted_at, signed_up_at_utc) VALUES (?, 77, ?, 'Mover', 'm@example.test', 'M77', 'approved', NOW(), UTC_TIMESTAMP())", [OLD, `profile-${OLD}`]);
  await run("UPDATE applications SET status = 'approved', signed_up_at_utc = UTC_TIMESTAMP() - INTERVAL 20 DAY");
  const mine = signCustomerToken(OLD, 1);

  // ---------- Something in every table that holds a number, whatever it is ----------
  await withoutChecks(async (conn) => {
    for (const { tableName, columnName, perRoom } of await phoneTables(conn)) for (const roomId of perRoom ? [1, 77] : [1]) {
      const [[has]] = await conn.query(`SELECT 1 AS found FROM ?? WHERE ?? = ?${perRoom ? ' AND game_room_id = ?' : ''} LIMIT 1`, [tableName, columnName, OLD, roomId]);
      if (has) continue;
      const [columns] = await conn.query("SELECT column_name AS name, data_type AS type, column_type AS choices, is_nullable AS nullable, column_default AS standard, extra AS extra FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?", [tableName]);
      const row = {};
      for (const column of columns) {
        if (/GENERATED|auto_increment/i.test(column.extra) && !/DEFAULT_GENERATED/i.test(column.extra)) continue;
        if (column.name === columnName) row[column.name] = OLD;
        else if (column.name === 'game_room_id') row[column.name] = roomId;
        else if (column.nullable === 'YES' || column.standard !== null) continue;
        else if (column.type === 'enum') row[column.name] = column.choices.match(/'([^']*)'/)[1];
        else if (/int|decimal|double|float/.test(column.type)) row[column.name] = roomId;
        else if (/date|time/.test(column.type)) row[column.name] = column.type === 'date' ? '2026-12-20' : '2026-12-20 10:00:00';
        else if (column.type === 'json') row[column.name] = '{}';
        else row[column.name] = `x${roomId}${tableName}`.slice(0, Math.min(10, Number(column.choices.match(/\((\d+)\)/)?.[1]) || 10));
      }
      await conn.query('INSERT INTO ?? SET ?', [tableName, row]);
    }
  });
  const post = (await run("INSERT INTO feed_posts (author_role, author_id, author_name, body, status, game_room_id) VALUES ('customer', ?, 'M', 'post', 'approved', 1)", [OLD])).insertId;
  await run("INSERT INTO feed_comments (post_id, author_role, author_id, author_name, body, game_room_id) VALUES (?, 'customer', ?, 'M', 'mine', 1)", [post, OLD]);
  for (const table of ['feed_likes', 'feed_fires']) await run(`INSERT INTO ${table} (post_id, liker_key) VALUES (?, ?)`, [post, `c:${OLD}`]);
  await run('INSERT INTO feed_seen (viewer_key, last_seen_at) VALUES (?, NOW())', [`c:${OLD}@1`]);
  await run("INSERT INTO feed_images (uploader_key, image_key, image_type, width, height, bytes) VALUES (?, 'it-k', 'image/png', 1, 1, 1)", [`c:${OLD}`]);
  await run('UPDATE promo_awards SET transaction_id = ? WHERE phone = ?', [`login:${OLD}`, OLD]);
  await run("INSERT INTO notifications (recipient_role, recipient_id, title, message, event_key, game_room_id, metadata) VALUES ('customer', ?, 'T', 'M', ?, 1, '{\"a\": 1}')", [OLD, `tier-change:${OLD}:x`]);
  const depositAt = async (id, phone, daysAgo, usd) => run(
    `INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, transaction_status, amount_usd, net_amount_usd, occurred_at_utc, occurred_at_eastern, rewards_pending)
     VALUES (?, ?, 1, ?, 'send', 'payment', 'Completed', ?, ?, UTC_TIMESTAMP() - INTERVAL ? DAY, UTC_TIMESTAMP() - INTERVAL ? DAY, 1)`, [id, id, phone, usd, usd, daysAgo, daysAgo]);
  await run("INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, full_pass_at) VALUES (1, 1, DATE(UTC_TIMESTAMP() - INTERVAL 60 DAY), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE enabled = 1");
  await depositAt('it-before', OLD, 5, 30);
  await depositAt('it-new-early', NEW, 40, 500); // before they signed up: never counts
  await depositAt('it-new', NEW, 2, 70); // already changed on PayFe
  const rewards = async () => {
    const conn = await db.getConnection();
    try { await conn.beginTransaction(); const result = await applyPayfeRewards(conn, 1); await conn.commit(); return result; } finally { conn.release(); }
  };
  await rewards();
  const counted = async (phone) => Number((await one("SELECT COALESCE(SUM(transaction_amount), 0) AS usd FROM transactions WHERE phone = ? AND game_room_id = 1 AND source = 'payfe'", [phone])).usd);
  assert.equal(await counted(OLD), 30);

  // ---------- Asking ----------
  const API = '/customer/phone-change';
  const ask = (step, body, token = mine) => call('POST', `${API}/${step}`, token, { newPhone: '(212) 555-0822', password: 'TestOnly123', code: '246810', ...body });
  assert.equal((await call('POST', `${API}/code`, null, {})).status, 401);
  assert.equal((await ask('code', { newPhone: '123' })).body.code, 'INVALID_PHONE');
  assert.equal((await ask('code', { newPhone: OLD })).body.code, 'SAME_PHONE');
  assert.equal((await ask('code', { password: 'wrong' })).body.code, 'WRONG_PASSWORD');
  assert.equal(texts.length, 0, 'no text before the password is right');
  assert.equal((await ask('code')).status, 200);
  assert.deepEqual(texts, [NEW]);
  assert.equal((await ask('confirm', { code: '111111' })).body.code, 'CODE_INVALID');
  assert.equal((await ask('confirm', { password: 'wrong' })).body.code, 'WRONG_PASSWORD');
  assert.equal((await ask('confirm', { newPhone: OTHER })).body.code, 'PHONE_TAKEN');
  const asked = await ask('confirm');
  assert.equal(asked.body.request.status, 'pending');
  assert.equal((await ask('code')).body.code, 'ALREADY_WAITING');
  assert.equal((await ask('confirm', {}, signCustomerToken(OTHER, 1))).body.code, 'ALREADY_WAITING', 'the same new number twice');

  // A new password cancels it: someone else may have asked.
  await updateCustomerPassword(OLD, 'TestOnly456');
  assert.equal((await call('GET', API, mine)).body.request, null);
  await updateCustomerPassword(OLD, 'TestOnly123');
  assert.equal((await ask('confirm')).body.request.status, 'pending');
  assert.equal((await call('DELETE', API, mine)).body.request, null);

  // One room said no, the other did not answer yet; then the player cancels the rest.
  const [HERE, THERE] = [(await one('SELECT name FROM game_rooms WHERE id = 1')).name, 'Other Room'];
  const answers = async (token) => { const { request: mineNow } = (await call('GET', API, token)).body; return [mineNow?.status, ...(mineNow?.rooms || []).map((room) => `${room.name} ${room.status}`)]; };
  const both = await ask('confirm');
  assert.deepEqual(both.body.rooms, [HERE, THERE]);
  assert.equal(both.body.keepDays, 30);
  const waiting = async (token) => (await call('GET', '/phone-changes', token)).body.waiting;
  let [request] = await waiting(here.token);
  assert.equal((await call('POST', `/phone-changes/${request.id}/reject`, there.token)).status, 409, 'not their request');
  assert.equal((await call('POST', `/phone-changes/${request.id}/reject`, here.token)).status, 200);
  assert.deepEqual(await answers(mine), ['pending', `${HERE} rejected`, `${THERE} pending`]);
  assert.equal((await waiting(there.token)).length, 1);
  assert.equal((await call('DELETE', API, mine)).body.request.status, 'rejected');
  assert.equal((await waiting(there.token)).length, 0);
  assert.equal((await ask('confirm')).body.request.status, 'pending');

  // ---------- The staff ----------
  assert.equal((await call('GET', '/phone-changes', basic)).status, 403);
  assert.equal((await call('GET', '/phone-changes', mine)).status, 403);
  [request] = await waiting(here.token);
  const [theirs] = await waiting(there.token);
  assert.notEqual(theirs.id, request.id, 'each room has its own request');
  assert.deepEqual({ ...request, id: 0, at: 0, oldDeposits: 0 }, { id: 0, at: 0, oldPhone: OLD, newPhone: NEW, name: 'Mover', mobileId: 'M-1', oldDeposits: 0, newDeposits: 2, otherRooms: 1 });
  assert.equal((await waiting(there.token)).length, 1);
  await run("UPDATE applications SET status = 'pending_review' WHERE phone = ? AND game_room_id = 77", [OLD]);
  assert.equal((await waiting(there.token)).length, 0);
  assert.equal((await call('POST', `/phone-changes/${theirs.id}/approve`, there.token)).status, 404, 'not their player');
  await run("UPDATE applications SET status = 'approved' WHERE phone = ? AND game_room_id = 77", [OLD]);
  assert.equal((await call('POST', `/phone-changes/${request.id}/approve`, there.token)).status, 404, 'not their request');
  const alerts = async (who, room) => Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_role = 'supervisor' AND recipient_id = ? AND game_room_id = ? AND read_at IS NULL AND JSON_EXTRACT(metadata, '$.requestId') = ?", [String(who.id), room, room === 1 ? request.id : theirs.id])).n);
  await clearDoneTasks(here.id, 1);
  assert.deepEqual([await alerts(here, 1), await alerts(there, 77)], [1, 1]);

  // Someone signed up with the new number meanwhile: nothing moves (either room).
  await run("INSERT INTO customers (phone, password_hash) VALUES (?, 'x')", [NEW]);
  assert.equal((await call('POST', `/phone-changes/${request.id}/approve`, here.token)).body.code, 'PHONE_TAKEN');
  await run('DELETE FROM customers WHERE phone = ?', [NEW]);

  // ---------- Approved in one room only ----------
  const tables = await phoneTables(db);
  const inRoom = async (phone, roomId) => Object.fromEntries(await Promise.all(tables.filter((table) => table.perRoom).map(async ({ tableName, columnName }) => [`${tableName}.${columnName}`, Number((await one('SELECT COUNT(*) AS n FROM ?? WHERE ?? = ? AND game_room_id = ?', [tableName, columnName, phone, roomId])).n)])));
  const texts77 = async (phone) => {
    const columns = await run("SELECT c.table_name AS tableName, c.column_name AS columnName FROM information_schema.columns c JOIN information_schema.columns r ON r.table_schema = c.table_schema AND r.table_name = c.table_name AND r.column_name = 'game_room_id' WHERE c.table_schema = DATABASE() AND c.data_type IN ('varchar', 'char', 'text', 'mediumtext', 'longtext', 'json')");
    const found = [];
    for (const { tableName, columnName } of columns) {
      if (['audit_logs', ...NOT_PLAYERS].includes(tableName)) continue;
      if (Number((await one('SELECT COUNT(*) AS n FROM ?? WHERE game_room_id = 77 AND CAST(?? AS CHAR) LIKE ?', [tableName, columnName, `%${phone}%`])).n)) found.push(`${tableName}.${columnName}`);
    }
    return found;
  };
  const [first1, first77] = [await inRoom(OLD, 1), await inRoom(OLD, 77)];
  assert.ok(Object.values(first77).every((n) => n > 0), 'every table has something to move');
  await run("INSERT INTO notifications (recipient_role, recipient_id, title, message, event_key, game_room_id) VALUES ('customer', ?, 'T', 'M', ?, 77)", [OLD, `tier-change:${OLD}:77`]);
  assert.equal((await call('POST', `/phone-changes/${theirs.id}/approve`, there.token)).status, 200);
  assert.deepEqual(await inRoom(OLD, 1), first1, 'the other room is untouched');
  assert.deepEqual(await inRoom(NEW, 77), first77);
  assert.deepEqual(await texts77(OLD), []);
  assert.deepEqual([await clearDoneTasks(there.id, 77) > 0, await alerts(there, 77), await alerts(here, 1)], [true, 0, 1]);
  const signIn = (phone) => call('POST', '/auth/login', null, { phone, password: 'TestOnly123' });
  const roomIds = async (phone) => (await signIn(phone)).body.gameRooms.map((room) => room.gameRoomId);
  assert.deepEqual([await roomIds(OLD), await roomIds(NEW)], [[1], [77]], 'two logins until the other room answers');
  assert.equal((await call('GET', '/customer/session', signCustomerToken(OLD, 77))).body.code, 'NUMBER_CHANGED');
  assert.equal((await call('GET', '/customer/session', mine)).status, 200);
  for (const token of [mine, signCustomerToken(NEW, 77)]) assert.deepEqual(await answers(token), ['pending', `${HERE} pending`, `${THERE} approved`]);
  assert.equal((await call('POST', '/customer/game-rooms/join', mine, { roomCode: '7777777', playerMobileId: 'M' })).body.code, 'NUMBER_CHANGED', 'no second account in that room');
  // Deposits are kept apart by room too.
  const { loadMovedPhones } = require('./movedPhones');
  const soon = new Date(Date.now() + 60000).toISOString();
  assert.deepEqual([(await loadMovedPhones(db, 77))(OLD, soon), (await loadMovedPhones(db, 1))(OLD, soon)], [NEW, OLD]);
  // The player stops the rest; another number is refused, the same one may be asked again.
  assert.equal((await call('DELETE', API, mine)).status, 200);
  assert.equal((await ask('code', { newPhone: '2125550825' })).body.code, 'TOO_SOON');
  const again = await ask('confirm');
  assert.deepEqual(again.body.request.rooms.map((room) => room.status).sort(), ['approved', 'pending']);
  [request] = await waiting(here.token);

  // ---------- Approved in the last room ----------
  const rowsOf = async (phone) => Object.fromEntries(await Promise.all(tables.map(async ({ tableName, columnName }) => [`${tableName}.${columnName}`, Number((await one('SELECT COUNT(*) AS n FROM ?? WHERE ?? = ?', [tableName, columnName, phone])).n)])));
  const points = (await call('GET', '/customer/session', mine)).body.pointsBalance;
  const before = await rowsOf(OLD);
  assert.ok(Object.values(before).every((n) => n > 0), 'every table has something to move');
  const newOnes = await rowsOf(NEW);
  const stamps = (await one('SELECT updated_at AS at FROM customer_usage WHERE phone = ? AND game_room_id = 1', [OLD])).at;
  await new Promise((resolve) => { setTimeout(resolve, 1100); });

  // A row that is in the way stops all of it.
  await run("INSERT INTO daily_spins (game_room_id, phone, spin_day, points, drawn_points) SELECT game_room_id, ?, spin_day, 1, 1 FROM daily_spins WHERE phone = ? AND game_room_id = 1 LIMIT 1", [NEW, OLD]);
  assert.equal((await call('POST', `/phone-changes/${request.id}/approve`, here.token)).status, 500);
  assert.deepEqual(await rowsOf(OLD), before, 'nothing moved');
  await run('DELETE FROM daily_spins WHERE phone = ? AND game_room_id = 1', [NEW]);

  const twice = await Promise.all([1, 2].map(() => call('POST', `/phone-changes/${request.id}/approve`, here.token)));
  assert.deepEqual(twice.map((result) => result.status).sort(), [200, 409], 'two taps at once move it once');
  const after = await rowsOf(NEW);
  // The login and the list of devices were there already: one of each is left.
  for (const key of Object.keys(before)) assert.equal(after[key], /^customers|home_screen/.test(key) ? 1 : before[key] + newOnes[key], key);
  assert.equal(Number((await one('SELECT updated_at = ? AS same FROM customer_usage WHERE phone = ? AND game_room_id = 1', [stamps, NEW])).same), 1);

  // The old number is nowhere any more, in any text of any table, but in the history.
  const columns = await run("SELECT c.table_name AS tableName, c.column_name AS columnName FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE' WHERE c.table_schema = DATABASE() AND c.data_type IN ('varchar', 'char', 'text', 'mediumtext', 'longtext', 'json')");
  const left = [];
  for (const { tableName, columnName } of columns) {
    if (['audit_logs', 'player_phone_changes', ...NOT_PLAYERS].includes(tableName)) continue;
    const { n } = await one('SELECT COUNT(*) AS n FROM ?? WHERE CAST(?? AS CHAR) LIKE ?', [tableName, columnName, `%${OLD}%`]);
    if (Number(n)) left.push(`${tableName}.${columnName}`);
  }
  assert.deepEqual(left, []);
  // Every link between tables still holds, and the checks are on again.
  const links = await run("SELECT table_name AS child, constraint_name AS name, GROUP_CONCAT(column_name ORDER BY ordinal_position) AS cols, MAX(referenced_table_name) AS parent, GROUP_CONCAT(referenced_column_name ORDER BY ordinal_position) AS parentCols FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND referenced_table_name IN ('customers', 'applications') GROUP BY table_name, constraint_name");
  assert.ok(links.length > 15);
  for (const link of links) {
    const on = link.cols.split(',').map((column, index) => `parent.${link.parentCols.split(',')[index]} = child.${column}`).join(' AND ');
    const { n } = await one(`SELECT COUNT(*) AS n FROM ${link.child} child LEFT JOIN ${link.parent} parent ON ${on} WHERE child.${link.cols.split(',')[0]} IN (?, ?) AND parent.phone IS NULL`, [OLD, NEW]);
    assert.equal(Number(n), 0, `${link.child} ${link.name}`);
  }
  for (let i = 0; i < 12; i += 1) assert.equal(Number((await one('SELECT @@FOREIGN_KEY_CHECKS AS on_')).on_), 1);
  assert.equal(await clearDoneTasks(here.id, 1) > 0, true);
  assert.deepEqual([await alerts(here, 1), await alerts(there, 77)], [0, 0]);

  // ---------- Signing in ----------
  const login = (phone, password = 'TestOnly123') => call('POST', '/auth/login', null, { phone, password });
  assert.equal((await call('GET', '/customer/session', mine)).body.code, 'NUMBER_CHANGED');
  assert.equal((await login(OLD)).body.code, 'NUMBER_CHANGED');
  assert.equal((await login(OLD, 'guess')).body.code, 'INVALID_CREDENTIALS');
  const signedIn = await login(NEW);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.gameRooms.length, 2);
  const now = signCustomerToken(NEW, 1);
  assert.equal((await call('GET', '/customer/session', now)).body.pointsBalance, points);
  assert.equal((await call('GET', API, now)).body.request.status, 'approved');
  assert.equal((await ask('code', { newPhone: '2125550824' }, now)).body.code, 'TOO_SOON');
  assert.equal((await signUp(OLD, 'Again')).code, 'NUMBER_CHANGED');

  // ---------- Deposits ----------
  await rewards();
  assert.equal(await counted(NEW), 100, 'the 30 from before and the 70 sent with the new number; not the 500 from before sign-up');
  // A full pass finds nothing else.
  await run('UPDATE game_room_payfe_rewards SET full_pass_at = NULL WHERE game_room_id = 1');
  await rewards();
  assert.equal(await counted(NEW), 100);
  // PayFe still sends one under the old number: through the real check.
  const { runPayfeSync } = require('./payfeSync');
  const wall = (at) => at.toISOString().slice(0, 19).replace('T', ' ');
  const payfeRow = (id, phone, usd) => ({ phoneNumber: phone, transactionId: id, referenceId: id, transactionType: 'Send', isFee: false, transactionDateTime: wall(new Date(Date.now() - 60000)), amountUsd: usd, amountSats: 1, transactionStatus: 'Completed', transactionSystem: 'BCS', grName: roomCode });
  const reportRows = [payfeRow('it-late', OLD, 15), { ...payfeRow('it-before', OLD, 30) }];
  const result = await runPayfeSync({
    env: { ...process.env, PAYFE_API_KEY: 'test', PAYFE_REPORT_SIGNING_SECRET: 'test' },
    fetch: async () => new Response(JSON.stringify({ isSucceed: true, status: 'Success', apiData: { count: reportRows.length, transactions: reportRows } }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal((await one("SELECT phone FROM payfe_transactions WHERE reference_id = 'it-late'")).phone, NEW);
  assert.equal((await one("SELECT phone FROM payfe_transactions WHERE reference_id = 'it-before'")).phone, NEW, 'a payment read again keeps the new number');
  assert.equal(await counted(NEW), 115);

  // ---------- The staff type it themselves ----------
  const FIXED = '12125550826';
  const type = (phone, newPhone, token = here.token) => call('PUT', `/supervisor/players/${phone}/number`, token, { newPhone });
  assert.deepEqual([(await type(NEW, FIXED, basic)).status, (await type(NEW, FIXED, now)).status, (await call('PUT', `/supervisor/players/${NEW}/number`, null, { newPhone: FIXED })).status], [403, 403, 401]);
  assert.equal((await type(NEW, '123')).body.code, 'INVALID_PHONE');
  assert.equal((await type(NEW, NEW)).body.code, 'SAME_PHONE');
  assert.equal((await type('12125550899', FIXED)).status, 404);
  assert.equal((await type(NEW, OTHER)).body.code, 'PHONE_TAKEN');
  assert.equal((await type(OTHER, OLD)).body.code, 'PHONE_TAKEN', 'still kept for the player who had it');
  assert.equal((await type(OTHER, '2125550827', there.token)).status, 404, 'not a player of that game room');
  await run("INSERT INTO player_phone_changes (old_phone, new_phone, asked_room_id, status, created_at_utc) VALUES (?, '12125550828', 1, 'pending', UTC_TIMESTAMP())", [OTHER]);
  assert.equal((await type(OTHER, '2125550827')).body.code, 'ALREADY_WAITING');
  assert.equal((await type(NEW, '2125550828')).body.code, 'PHONE_TAKEN');
  await run('DELETE FROM player_phone_changes WHERE old_phone = ?', [OTHER]);
  // An ordinary supervisor (not a master) may, right away and only for their own game room.
  const had = await inRoom(NEW, 1);
  assert.deepEqual(await type(NEW, '(212) 555-0826'), { status: 200, body: { success: true, name: 'Mover', newPhone: FIXED } });
  assert.deepEqual([await inRoom(FIXED, 1), await roomIds(FIXED), await roomIds(NEW)], [had, [1], [77]]);
  assert.equal((await call('GET', '/customer/session', now)).body.code, 'NUMBER_CHANGED');
  const told = await one("SELECT message FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND game_room_id = 1 ORDER BY id DESC LIMIT 1", [FIXED]);
  assert.match(told.message, /changed it to the number ending in 0826/);
  const entry = await one("SELECT actor_name AS who, details FROM audit_logs WHERE action = 'phone_changed' ORDER BY id DESC LIMIT 1");
  assert.deepEqual([entry.who, (typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details).by], ['it-phone-here', 'staff']);
  // The other game room: a third number is refused, the same one joins the two logins again.
  assert.equal((await type(NEW, '2125550829', there.token)).body.code, 'PHONE_TAKEN');
  assert.equal((await type(NEW, FIXED, there.token)).status, 200);
  assert.deepEqual((await roomIds(FIXED)).sort(), [1, 77]);
  // A typing mistake is put right at once.
  assert.equal((await type(FIXED, NEW)).status, 200);
  assert.equal((await type(FIXED, NEW, there.token)).status, 200);
  assert.deepEqual((await roomIds(NEW)).sort(), [1, 77]);
  await rewards();
  assert.equal(await counted(NEW), 115, 'the deposits moved along');

  // After 30 days the old number is free, for a player of its own.
  await run("UPDATE player_phone_changes SET decided_at_utc = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE status = 'approved'");
  assert.equal((await login(OLD)).body.code, 'INVALID_CREDENTIALS');
  assert.equal((await signUp(OLD, 'Somebody')).success, true);
  assert.equal((await login(NEW)).status, 200);
});

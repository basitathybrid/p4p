// The two checks for new players, end to end: the ID before anything free, and no internet phone
// numbers. Only runs with NEW_IT=1, NODE_ENV=test and a migrated database named *_test. Twilio and
// Didit are pretended: nothing is sent or paid.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const ready = process.env.NEW_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('New players: ID first, and a real mobile number', { skip: !ready && 'needs NEW_IT=1 and a *_test database' }, async (t) => {
  Object.assign(process.env, { JWT_SECRET: 'new-player-secret', DIDIT_API_KEY: 'sk_test_x', DIDIT_WORKFLOW_ID: 'flow', DIDIT_WEBHOOK_SECRET: 'hook' });
  const [NEW, OLD, TWIN, LOST, GOOGLE, GONE] = ['12125550701', '12125550702', '12125550703', '12125550704', '12125550790', '12125550791'];
  const INTERNET = new Set([GOOGLE, GONE, LOST]);
  const twilio = require('./services/twilioService');
  const [texts, lookups] = [[], []];
  let twilioDown = false;
  const digits = (phone) => { const all = String(phone).replace(/\D/g, ''); return all.length === 10 ? `1${all}` : all; };
  twilio.startOtpVerification = async (phone) => { texts.push(digits(phone)); return { ok: true }; };
  twilio.checkOtpVerification = async (phone, code) => ({ ok: code === '246810' });
  twilio.lookUpLineType = async (phone) => {
    if (twilioDown) throw Object.assign(new Error('down'), { code: 'TIMEOUT' });
    lookups.push(phone);
    return INTERNET.has(phone) ? { type: 'nonFixedVoip', carrier: 'Google (Grand Central)' } : phone === OLD ? { type: 'fixedVoip', carrier: 'Comcast' } : { type: 'mobile', carrier: 'AT&T' };
  };
  const sessions = new Map();
  const realFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    if (address.startsWith('http://127.0.0.1')) return realFetch(url, options);
    if (options.method === 'POST') { const id = crypto.randomUUID(); sessions.set(id, {}); return Response.json({ session_id: id, url: `https://verify.didit.me/session/${id}` }, { status: 201 }); }
    if (options.method === 'DELETE') return Response.json({});
    return Response.json(sessions.get(address.match(/session\/([0-9a-f-]{36})\//)?.[1]) || {});
  };
  const db = require('./db');
  const { app } = require('./index');
  require('./requestHours').now = () => new Date('2027-01-06T17:00:00Z'); // never in the closed weekend nights
  const { signCustomerToken, signSupervisorToken, signBasicUserToken } = require('./auth');
  const { runJob } = require('./internetNumbers');
  const { bonusStatus } = require('./bonusRules');
  const { recordCustomerLogin } = require('./missionService');
  const { clearDoneTasks } = require('./doneTasks');
  const { giveLoginBonus } = require('./promos');
  const { easternDateString } = require('./easternTime');
  const run = async (sql, params) => (await db.query(sql, params))[0];
  const one = async (sql, params) => (await run(sql, params))[0];
  const clean = async () => {
    for (const table of ['birthday_id_checks', 'birthday_freeplay_grants', 'customer_birthdays', 'birthday_verifications', 'bonus_unlocks', 'daily_spins', 'mini_game_runs', 'promo_awards', 'promo_settings', 'promo_runs', 'customer_points_ledger', 'customer_login_days', 'game_credit_requests', 'payfe_transactions', 'daily_missions', 'notifications', 'player_phone_changes', 'signup_problems', 'signup_sessions', 'internet_numbers', 'phone_kinds', 'customer_usage', 'applications', 'customers']) await run(`DELETE FROM ${table}`);
  };
  await clean();
  await run("INSERT INTO game_rooms (id, name, room_code) VALUES (77, 'Other Room', '7777777') ON DUPLICATE KEY UPDATE name = VALUES(name)");
  const staff = async (name, room, master, owner = 0) => {
    await run("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active, is_master, is_platform_owner) VALUES (?, ?, 'x', ?, ?, 1, ?, ?) ON DUPLICATE KEY UPDATE is_active = 1, is_master = VALUES(is_master)", [name, `${name}@example.test`, name, room, master, owner]);
    const { id } = await one('SELECT id FROM supervisors WHERE username = ?', [name]);
    return { id, token: signSupervisorToken({ id, username: name, name, gameRoomId: room }) };
  };
  const [master, plain, other] = [await staff('it-new-master', 1, 1), await staff('it-new-plain', 1, 0), await staff('it-new-other', 77, 1)];
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { global.fetch = realFetch; server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await clean(); await db.end(); });
  const call = async (method, path, token, body) => {
    const response = await realFetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { Origin: 'https://site.test', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const { room_code: roomCode } = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const form = (phone, name) => ({ phone, name, email: `n${phone}@example.test`, password: 'TestOnly123', roomCode, playerMobileId: `N-${phone.slice(-6)}` });
  const signUp = async (phone, name) => {
    const asked = await call('POST', 'signup/request', null, form(phone, name));
    if (asked.status !== 200) return asked;
    return call('POST', 'signup/verify', null, { phone, otpCode: '246810', signupKey: asked.body.signupKey });
  };
  const approve = (phone) => run("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  const load = (phone, amount) => run(
    `INSERT INTO payfe_transactions (reference_id, transaction_id, game_room_id, phone, transaction_type, kind, transaction_status, gr_name, occurred_at_utc, occurred_at_eastern, amount_usd, net_amount_usd)
     VALUES (?, ?, 1, ?, 'send', 'payment', 'completed', '6326749', UTC_TIMESTAMP(), UTC_TIMESTAMP(), ?, ?)`, [crypto.randomUUID(), crypto.randomUUID(), phone, amount, amount]);
  const status = (phone, room = 1) => bonusStatus(db, phone, room);
  const token = (phone, room = 1) => signCustomerToken(phone, room);

  // ---------- Internet numbers ----------
  const refused = await signUp(GOOGLE, 'Goo Gle');
  assert.deepEqual([refused.status, refused.body.code], [400, 'INTERNET_NUMBER']);
  assert.match(refused.body.message, /Google Voice or TextNow/);
  assert.equal(texts.length, 0, 'no text is paid for');
  assert.equal(await one('SELECT 1 AS yes FROM signup_sessions WHERE phone = ?', [GOOGLE]), undefined);
  // Written in other ways, or straight at the code step: still no account.
  for (const written of ['(212) 555-0790', '+1 212-555-0790', '2125550790', ` ${GOOGLE} `]) {
    assert.ok(['INTERNET_NUMBER', 'INVALID_PHONE'].includes((await signUp(written, 'Goo Gle')).body.code), written);
  }
  assert.notEqual((await call('POST', 'signup/verify', null, { phone: GOOGLE, otpCode: '246810', signupKey: 'x' })).status, 200);
  assert.notEqual((await call('POST', 'signup/resend', null, { phone: GOOGLE, signupKey: 'x' })).status, 200);
  assert.equal(await one('SELECT 1 AS yes FROM applications WHERE phone = ?', [GOOGLE]), undefined);
  assert.equal(lookups.length, 1, 'each number is asked about once');
  assert.equal((await one('SELECT refused_reason AS reason FROM signup_problems WHERE phone = ?', [GOOGLE])).reason, 'internet_number');

  // A home line from the cable company and a mobile are fine. Twilio down: nobody is held up.
  assert.equal((await signUp(OLD, 'Olga Old')).body.success, true);
  assert.equal((await signUp(NEW, 'Nora New')).body.success, true);
  assert.equal((await signUp(TWIN, 'Nora New')).body.success, true);
  twilioDown = true;
  assert.equal((await signUp(LOST, 'Lou Lost')).body.success, true);
  await runJob();
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM notifications WHERE event_key LIKE ?', ['internet-numbers:%'])).n), 0);
  twilioDown = false;
  for (const phone of [OLD, NEW, TWIN, LOST]) await approve(phone);
  // Everyone who was here before the rule.
  await run('UPDATE applications SET id_needed = 0 WHERE phone = ?', [OLD]);

  await runJob();
  await runJob();
  const alerts = await run("SELECT recipient_id AS id, message, game_room_id AS room FROM notifications WHERE event_key LIKE 'internet-numbers:%'");
  assert.deepEqual(alerts.filter((alert) => [master.id, plain.id, other.id].includes(Number(alert.id))).map((alert) => [Number(alert.id), alert.room]), [[master.id, 1]], 'only this room\'s master, once');
  assert.match(alerts[0].message, /^1 player uses/);
  const list = async (who) => call('GET', 'internet-numbers', who);
  assert.deepEqual((await list(master.token)).body.players.map((row) => [row.phone, row.service, row.kept]), [[LOST, 'Google Voice', false]]);
  assert.deepEqual((await list(other.token)).body.players, []);
  assert.equal((await list(plain.token)).status, 403);
  assert.equal((await list(token(LOST))).status, 403);
  assert.ok([401, 403].includes((await list(signBasicUserToken({ id: 1, username: 'b', name: 'B', gameRoomId: 1 }))).status));
  assert.equal((await call('PUT', `internet-numbers/${LOST}`, other.token, { kept: true })).status, 404);
  assert.equal((await call('PUT', `internet-numbers/${LOST}`, plain.token, { kept: true })).status, 403);
  const unread = async () => Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND event_key LIKE 'internet-numbers:%' AND read_at IS NULL", [String(master.id)])).n);
  await clearDoneTasks(master.id, 1);
  assert.equal(await unread(), 1);
  assert.equal((await call('PUT', `internet-numbers/${LOST}`, master.token, { kept: true })).status, 200);
  assert.equal((await list(master.token)).body.players[0].kept, true);
  await clearDoneTasks(master.id, 1);
  assert.equal(await unread(), 0, 'decided: the alert is done');
  assert.equal((await one('SELECT status FROM applications WHERE phone = ?', [LOST])).status, 'approved', 'nothing happens by itself');

  // Changing to one is refused, for the player and for staff.
  const change = await call('POST', 'customer/phone-change/code', token(NEW), { newPhone: GONE, password: 'TestOnly123' });
  assert.equal(change.body.code, 'INTERNET_NUMBER', JSON.stringify(change));
  assert.ok(!texts.includes(GONE));

  // ---------- The ID before anything free ----------
  await run("INSERT INTO game_credit_settings (game_room_id, points_per_dollar, claim_day) VALUES (1, 100, NULL) ON DUPLICATE KEY UPDATE points_per_dollar = 100, claim_day = NULL");
  await run("INSERT INTO daily_missions (title, description, mission_type, target, reward_points, status, game_room_id) VALUES ('Sign in', 'x', 'Login Streak', 1, 10, 'Active', 1)");
  await run("INSERT INTO daily_spin_settings (game_room_id, enabled, rules) VALUES (1, 1, '{}') ON DUPLICATE KEY UPDATE enabled = 1");
  const points = async (phone) => Number((await one('SELECT COALESCE(SUM(points), 0) AS n FROM customer_points_ledger WHERE phone = ?', [phone])).n);
  assert.deepEqual([(await status(NEW)).enough, (await status(NEW)).idCheck], [false, 'needed']);
  assert.equal((await call('POST', 'birthday/me/id-check/start', token(NEW))).body.code, 'BONUS_LOCKED', 'a paid check needs the $25');
  for (const phone of [NEW, OLD, TWIN]) await load(phone, 30);
  assert.deepEqual([(await status(OLD)).unlocked, (await status(OLD)).idCheck], [true, null], 'who was here before is not asked');
  assert.deepEqual([(await status(NEW)).enough, (await status(NEW)).unlocked, (await status(NEW)).leftPoints], [true, false, 0]);
  // An unlock by hand is only for the $25.
  assert.equal((await call('PUT', `bonus/players/${NEW}`, master.token, { unlocked: true })).body.bonus.unlocked, false);
  await recordCustomerLogin(NEW, 1);
  await recordCustomerLogin(OLD, 1);
  assert.deepEqual([await points(NEW), await points(OLD)], [0, 10]);
  assert.equal((await call('POST', 'spin', token(NEW))).body.code, 'BONUS_ID');
  assert.equal((await call('GET', 'spin/me', token(NEW))).body.spin, null);
  assert.equal((await call('GET', 'bonus/me', token(NEW))).body.bonus.idCheck, 'needed');
  // Claims are open: before the check their points can only be cashback.
  const claim = await call('POST', 'game-credit/me/requests', token(NEW), { amount: 5, game: 'Golden Dragon', gameUsername: 'x' });
  assert.ok(!['BONUS_LOCKED', 'BONUS_ID'].includes(claim.body.code), JSON.stringify(claim.body));
  // A typed-in answer from Didit, or an own photo, opens nothing.
  await call('POST', 'birthday/me/id-check/refresh?status=Approved&verificationSessionId=x', token(NEW));
  assert.equal((await call('POST', 'birthday/me/verification?dob=1990-02-03&idType=passport', token(NEW), {})).body.code, 'USE_ID_CHECK');
  assert.equal((await status(NEW)).unlocked, false);

  // Also in a room without Birthday Freeplay the check opens, and its other pages stay closed.
  await run("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'birthday_freeplay', 0) ON DUPLICATE KEY UPDATE enabled = 0");
  assert.equal((await status(NEW)).unlocked, false);
  assert.equal((await call('GET', 'birthday/freeplay', master.token)).body.code, 'FEATURE_OFF');
  const check = async (phone, name) => {
    const started = await call('POST', 'birthday/me/id-check/start', token(phone));
    assert.equal(started.status, 201, JSON.stringify(started.body));
    sessions.set(started.body.url.split('/').at(-1), { status: 'Approved', id_verifications: [{ full_name: name, date_of_birth: '1990-02-03', issuing_state: 'USA', document_type: 'Passport', expiration_date: '2099-01-01' }] });
    return (await call('POST', 'birthday/me/id-check/refresh', token(phone))).body.status;
  };
  assert.equal(await check(NEW, 'Nora New'), 'verified');
  assert.equal((await one("SELECT message FROM notifications WHERE recipient_id = ? AND title LIKE 'Birthday verified%'", [NEW])).message, 'Your birthday is verified and your free rewards are unlocked.');
  await run("UPDATE game_room_features SET enabled = 1 WHERE game_room_id = 1 AND feature_key = 'birthday_freeplay'");
  assert.deepEqual([(await status(NEW)).unlocked, (await status(NEW)).idCheck], [true, null]);
  await recordCustomerLogin(NEW, 1);
  assert.equal(await points(NEW), 10, "today's mission comes after all");
  assert.equal((await call('POST', 'spin', token(NEW))).status, 200);

  // The same person with a second account: staff decide, and nothing opens before that.
  assert.equal(await check(TWIN, 'Nora New'), 'pending');
  assert.match((await one("SELECT check_note AS note FROM birthday_verifications WHERE customer_phone = ? AND status = 'pending'", [TWIN])).note, /^Nora New.* same name and birthday, so this may be a second account\./);
  assert.deepEqual([(await status(TWIN)).unlocked, (await status(TWIN)).idCheck], [false, 'waiting']);
  assert.equal((await call('POST', 'spin', token(TWIN))).body.code, 'BONUS_ID');
  const { id: twinId } = await one("SELECT id FROM birthday_verifications WHERE customer_phone = ? AND status = 'pending'", [TWIN]);
  assert.equal((await call('POST', `birthday/verifications/${twinId}/reject`, master.token, { reason: 'already_used' })).status, 200);
  assert.match((await one("SELECT message FROM notifications WHERE recipient_id = ? AND message LIKE 'This ID is already used%'", [TWIN])).message, /message us in the chat\.$/);
  assert.deepEqual([(await status(TWIN)).unlocked, (await status(TWIN)).idCheck], [false, 'needed']);

  // An earlier player who was rejected or left and signs up again is a new one.
  await run("UPDATE applications SET status = 'rejected' WHERE phone = ?", [OLD]);
  assert.equal((await signUp(OLD, 'Olga Old')).body.success, true);
  await approve(OLD);
  assert.equal((await status(OLD)).unlocked, false);

  // The login bonus takes no place and comes after the check.
  assert.equal(await giveLoginBonus(1, TWIN), null, 'off');
  const promoRun = await run("INSERT INTO promo_runs (game_room_id, kind, versions, started_at, started_by) VALUES (1, 'login_bonus', ?, ?, 'IT')", [JSON.stringify([{ at: `${easternDateString()} 00:00:00`, points: 100, players: 5 }]), `${easternDateString()} 00:00:00`]);
  await run("INSERT INTO promo_settings (game_room_id, kind, enabled, rules, run_id) VALUES (1, 'login_bonus', 1, ?, ?)", [JSON.stringify({ points: 100, players: 5 }), promoRun.insertId]);
  assert.equal(await giveLoginBonus(1, TWIN), 'id');
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM promo_awards')).n), 0);
});

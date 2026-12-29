// End to end on a real, empty database: only runs with SPIN_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.SPIN_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Daily Spin, from switching on to the last point of the day', { skip: !ready && 'needs SPIN_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'spin-integration-secret';
  const db = require('./db');
  // Not about the $25 rules (bonusRulesIntegration.test.js): every player may have everything.
  require('./bonusRules').readPlayer = async () => ({ loaded: 25, byHand: false, tier: 'Gold', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 1000 });
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { DEFAULTS } = require('./dailySpin');
  const { getPointsSummary } = require('./gameCredit');
  const { addDays, easternDateString } = require('./easternTime');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  const count = async (sql, params) => Number((await one(`SELECT COUNT(*) AS n FROM ${sql}`, params)).n);
  await resetSignupState();
  // A clean start when the test ran before on this database.
  await db.query('DELETE FROM daily_spins');
  await db.query('DELETE FROM daily_spin_settings');
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-spin', 'it-spin@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-spin'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-spin'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-spin', name: 'IT Super', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const phones = Array.from({ length: 12 }, (_, index) => `121255503${String(index).padStart(2, '0')}`);
  for (const phone of phones) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode: room.room_code, name: 'Spin Player', phone, email: `s${phone}@example.test`, password: 'TestOnly123', playerMobileId: `S-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const tokens = phones.map((phone) => signCustomerToken(phone, 1));
  const today = easternDateString();
  const given = async () => Number((await one('SELECT COALESCE(SUM(points), 0) AS n FROM daily_spins')).n);

  // Off: players see nothing and cannot spin; staff always see their page.
  assert.equal((await call('GET', 'features', tokens[0])).body.features.daily_spin, false);
  assert.equal((await call('GET', 'features', staff)).body.features.daily_spin, true);
  assert.equal((await call('GET', 'spin/me', tokens[0])).body.spin, null);
  assert.equal((await call('POST', 'spin', tokens[0])).body.code, 'SPIN_OFF');
  assert.deepEqual((await call('GET', 'spin/manage', staff)).body.rules, DEFAULTS);

  // Only supervisors switch it on.
  const on = { enabled: true, ...DEFAULTS };
  assert.equal((await call('PUT', 'spin/settings', tokens[0], on)).status, 403);
  assert.equal((await call('GET', 'spin/manage', tokens[0])).status, 403);
  assert.equal((await call('PUT', 'spin/settings', staff, { ...on, dailyPoints: 0 })).status, 400);
  assert.equal((await call('PUT', 'spin/settings', staff, on)).status, 200);
  assert.equal(await count("audit_logs WHERE action = 'daily_spin_started'") > 0, true);
  assert.equal((await call('GET', 'features', tokens[0])).body.features.daily_spin, true);

  // One spin a day, also when the button is pressed ten times at once.
  const before = await points(phones[0]);
  const presses = await Promise.all(Array.from({ length: 10 }, () => call('POST', 'spin', tokens[0])));
  const wins = presses.filter((press) => press.status === 200);
  assert.equal(wins.length, 1);
  assert.ok(presses.every((press) => press.status === 200 || press.body.code === 'ALREADY_SPUN'));
  const win = wins[0].body;
  assert.equal(win.points, DEFAULTS.prizes[win.slice].points);
  assert.equal(await points(phones[0]), before + win.points);
  const seen = (await call('GET', 'spin/me', tokens[0])).body.spin;
  assert.deepEqual([seen.mine.points, seen.soldOut, seen.day], [win.points, false, today]);
  const history = (await call('GET', `supervisor/customers/${phones[0]}/mission-rewards`, staff)).body;
  assert.ok(history.rewards.some((reward) => reward.description === 'Daily Spin' && reward.points === win.points && reward.activityDate === today));

  // Not approved: no wheel, no spin.
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [phones[1]]);
  assert.equal((await call('GET', 'spin/me', tokens[1])).body.code, 'NOT_APPROVED');
  assert.equal((await call('POST', 'spin', tokens[1])).body.code, 'NOT_APPROVED');
  await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phones[1]]);

  // Everyone at once on a small total: it is never passed, and the rest hear it is gone.
  await db.query('DELETE FROM daily_spins');
  const prizes = DEFAULTS.prizes.map((prize, index) => ({ points: index % 2 ? 20 : 10, chance: index < 4 ? 13 : 12 }));
  assert.equal((await call('PUT', 'spin/settings', staff, { enabled: true, dailyPoints: 75, prizes })).status, 200);
  const rush = await Promise.all(tokens.map((token) => call('POST', 'spin', token)));
  assert.equal(await given(), 70);
  const late = rush.findIndex((press) => press.status !== 200);
  assert.ok(late >= 0 && rush.every((press) => press.status === 200 || press.body.code === 'SOLD_OUT'));
  assert.equal((await call('GET', 'spin/me', tokens[late])).body.spin.soldOut, true);
  const manage = (await call('GET', 'spin/manage', staff)).body;
  assert.deepEqual(manage.days, [{ day: today, players: rush.filter((press) => press.status === 200).length, points: 70 }]);
  assert.equal(manage.spins.length, manage.days[0].players);

  // The next day everybody can spin again.
  await db.query('UPDATE daily_spins SET spin_day = ?', [addDays(today, -1)]);
  assert.equal((await call('POST', 'spin', tokens[late])).status, 200);

  // $1 becomes twice as many points: what players have doubles, the total of the day does not.
  const { drawn } = await one('SELECT drawn_points AS drawn FROM daily_spins WHERE spin_day = ?', [today]);
  await db.query('UPDATE daily_spins SET points = CEIL(points * ? / ?) WHERE game_room_id = 1', [200, 100]);
  assert.equal(await points(phones[late]) >= Number(drawn) * 2, true);
  assert.equal((await call('GET', 'spin/manage', staff)).body.days[0].points, Number(drawn));

  // Off again: gone for players, and what they won stays.
  const kept = await points(phones[late]);
  assert.equal((await call('PUT', 'spin/settings', staff, { enabled: false, dailyPoints: 75, prizes })).status, 200);
  assert.equal((await call('GET', 'spin/me', tokens[late])).body.spin, null);
  assert.equal(await points(phones[late]), kept);
});

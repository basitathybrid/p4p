// End to end on a real, empty database: only runs with PROMOS_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.PROMOS_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Promos, from switching on to points, refunds and removal', { skip: !ready && 'needs PROMOS_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'promos-integration-secret';
  const db = require('./db');
  // Not about the $25 rules (bonusRulesIntegration.test.js): every player may have everything.
  require('./bonusRules').readPlayer = async () => ({ loaded: 25, byHand: false, tier: 'Gold', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 1000 });
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { processPromos, DEFAULTS } = require('./promos');
  const { getPointsSummary } = require('./gameCredit');
  const { easternDateString, toEasternWallTime } = require('./easternTime');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  const count = async (sql, params) => Number((await one(`SELECT COUNT(*) AS n FROM ${sql}`, params)).n);
  await resetSignupState();
  // A clean start when the test ran before on this database.
  await db.query("UPDATE promo_settings SET enabled = 0, run_id = NULL");
  await db.query('DELETE FROM promo_awards');
  await db.query('DELETE FROM promo_runs');
  await db.query("DELETE FROM transactions WHERE transaction_id LIKE 'it-promo-%'");
  await db.query("DELETE FROM notifications WHERE event_key LIKE 'promo%'");
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-promos', 'it-promos@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-promos'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-promos'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-promos', name: 'IT Super', gameRoomId: 1 });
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
  const names = ['Ana', 'Ben', 'Cara', 'Dan', 'Eva', 'Fay'];
  const [ana, ben, cara, dan, eva, fay] = names.map((name, index) => `1212555020${index}`);
  for (const [index, name] of names.entries()) {
    const phone = `1212555020${index}`;
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode: room.room_code, name: `${name} Promo`, phone, email: `p${phone}@example.test`, password: 'TestOnly123', playerMobileId: `M-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
    await db.query("UPDATE applications SET status = 'approved' WHERE phone = ?", [phone]);
  }
  const player = signCustomerToken(ana, 1);

  const start = Date.now();
  const at = (seconds) => new Date(start + seconds * 1000);
  let nextId = 0;
  const deposit = async (phone, amount, seconds, { fees = 0, status = 'Completed' } = {}) => {
    const id = `it-promo-${nextId += 1}`;
    await db.query(
      `INSERT INTO transactions (transaction_id, phone, transaction_type, transaction_datetime, transaction_amount, amount_before_fees, transaction_status, gr_name, game_room_id)
       VALUES (?, ?, 'send', ?, ?, ?, ?, '6326749', 1)`,
      [id, phone, toEasternWallTime(at(seconds).toISOString()), amount - fees, amount, status],
    );
    return id;
  };
  const check = (seconds) => processPromos({ now: at(seconds) });
  const first = { enabled: true, ...DEFAULTS.first_players, players: 2 };
  const happy = { enabled: true, ...DEFAULTS.happy_hour, fromHour: 0, toHour: 24 };

  // Both off: players see nothing.
  assert.deepEqual((await call('GET', 'promos/me', player)).body.promos, []);
  assert.equal((await call('GET', 'features', player)).body.features.promos, false);
  assert.equal((await call('GET', 'features', staff)).body.features.promos, true);
  await deposit(fay, 100, -60);
  assert.deepEqual(await check(700), { given: 0, waiting: 0, checking: 0, takenBack: 0 });

  // Only supervisors, and only good settings.
  assert.equal((await call('PUT', 'promos/first_players', player, first)).status, 403);
  assert.equal((await call('PUT', 'promos/first_players', staff, { ...first, points: 0 })).status, 400);
  assert.equal((await call('PUT', 'promos/first_players', staff, first)).status, 200);
  assert.equal((await call('GET', 'features', player)).body.features.promos, true);

  // $100 before fees counts; the first check only marks the places.
  await deposit(cara, 100, 30);
  const benFirst = await deposit(ben, 100, 20, { fees: 3 });
  await deposit(ana, 99, 10);
  await deposit(dan, 100, 40);
  assert.equal((await check(60)).checking, 2);
  assert.equal(await points(ben), 0);
  // Eva sent it before Cara, but it arrives later, still in time.
  await deposit(eva, 100, 25);
  await check(120);
  assert.equal((await call('GET', 'promos/me', player)).body.promos[0].placesLeft, 0);
  const done = await check(700);
  assert.equal(done.given, 2);
  assert.deepEqual([await points(ben), await points(eva), await points(cara), await points(dan), await points(ana), await points(fay)], [1000, 1000, 0, 0, 0, 0]);
  await Promise.all([check(760), check(760)]);
  assert.equal(await points(ben), 1000, 'never twice');
  assert.equal(await count("notifications WHERE recipient_id = ? AND event_key LIKE 'promo:%'", [ben]), 1);
  // All places given: it switched itself off, and players read that it ended.
  assert.equal(await count("promo_settings WHERE enabled = 1"), 0);
  assert.equal((await one('SELECT ended_by FROM promo_runs')).ended_by, 'All places taken');
  const seen = async (phone) => (await call('GET', 'promos/me', signCustomerToken(phone, 1))).body.promos;
  assert.deepEqual(await seen(ben), [{ kind: 'first_players', ended: true, today: false, players: 2, mine: [{ status: 'given', points: 1000 }] }]);
  assert.deepEqual((await seen(ana))[0].mine, []);
  const { features } = (await call('GET', 'features', player)).body;
  assert.deepEqual([features.promos, features.promo_ended], [false, true]);
  assert.ok((await call('GET', 'promos/manage', staff)).body.promos[0].endedUntil);
  assert.equal(await count("notifications WHERE event_key LIKE 'promo-done:%' AND recipient_id = ?", [String(supervisor.id)]), 1);

  // The list says who won and why others did not.
  const { runs } = (await call('GET', 'promos/manage', staff)).body;
  const winners = async (runId = runs[0].id) => (await call('GET', `promos/runs/${runId}`, staff)).body;
  let list = await winners();
  assert.deepEqual(list.winners.map((row) => `${row.place} ${row.name} ${row.deposit}`), ['1 Ben Promo 100', '2 Eva Promo 100']);
  assert.deepEqual(Object.fromEntries(list.missed.map((row) => [row.name.split(' ')[0], row.reason])), { Ana: 'too_small', Cara: 'full', Dan: 'full', Fay: 'too_early' });
  assert.equal((await call('GET', `promos/runs/${runs[0].id}`, player)).status, 403);

  // A refund takes the points back and the next in line gets the place.
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE transaction_id = ?", [benFirst]);
  assert.equal((await check(800)).takenBack, 1);
  assert.deepEqual([await points(ben), await points(cara), await points(dan)], [0, 1000, 0]);
  assert.equal((await winners()).missed.find((row) => row.name === 'Ben Promo').reason, 'refunded');

  // Removing a winner does the same, and giving it back needs a free place.
  const evaAward = (await winners()).winners.find((row) => row.name === 'Eva Promo');
  assert.equal((await call('POST', `promos/awards/${evaAward.id}/remove`, staff)).status, 200);
  assert.equal((await call('POST', `promos/awards/${evaAward.id}/remove`, staff)).status, 409);
  await check(860);
  assert.deepEqual([await points(eva), await points(dan)], [0, 1000]);
  assert.equal((await call('POST', `promos/awards/${evaAward.id}/restore`, staff)).body.code, 'FULL');
  await db.query("UPDATE promo_runs SET versions = JSON_ARRAY_APPEND(versions, '$', JSON_SET(JSON_EXTRACT(versions, '$[0]'), '$.players', 3))");
  assert.equal((await call('POST', `promos/awards/${evaAward.id}/restore`, staff)).status, 200);
  assert.equal(await points(eva), 1000);

  // Staff see them among the player's points.
  const history = (await call('GET', `supervisor/customers/${eva}/mission-rewards`, staff)).body;
  assert.match(JSON.stringify(history), /First players bonus on a deposit of \$100/);

  // Ended: points stay, a deposit from before still counts when it arrives late, later ones do not.
  // (The run is moved an hour back, so Fay's deposit of a minute ago was made while it was on.)
  const hourAgo = toEasternWallTime(at(-3600).toISOString());
  await db.query("UPDATE promo_runs SET started_at = ?, versions = JSON_SET(versions, '$[0].at', ?, '$[1].players', 5) WHERE id = ?", [hourAgo, hourAgo, runs[0].id]);
  // A day later the message is gone.
  await db.query('UPDATE promo_runs SET ended_at = ended_at - INTERVAL 25 HOUR, started_at = started_at - INTERVAL 25 HOUR');
  assert.deepEqual(await seen(ben), []);
  await db.query('UPDATE promo_runs SET ended_at = ended_at + INTERVAL 25 HOUR, started_at = started_at + INTERVAL 25 HOUR');
  await deposit(ana, 100, 900);
  await check(2000);
  assert.deepEqual([await points(cara), await points(eva), await points(fay), await points(ana)], [1000, 1000, 1000, 0]);

  // Happy hour with approval: the points wait, one press gives them all.
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, approval: true })).status, 200);
  // The promo started a moment ago; the test's deposits are sent a little later.
  const day = easternDateString(at(1000));
  await deposit(ana, 50, 1000);
  await deposit(ben, 49, 1001);
  await deposit(ana, 50, 1002);
  const waiting = await check(1700);
  assert.equal(waiting.waiting >= 1, true);
  assert.equal(await points(ana), 0);
  const happyRun = (await call('GET', 'promos/manage', staff)).body.runs.find((run) => run.kind === 'happy_hour').id;
  assert.equal((await call('POST', `promos/runs/${happyRun}/approve`, staff, { day })).status, 200);
  assert.equal(await points(ana), 3000);
  assert.equal((await call('POST', `promos/runs/${happyRun}/approve`, staff, { day })).body.approved, 0);
  await check(1800);
  assert.equal(await points(ana), 3000, 'once a day');

  // The staff's own title reaches the player, and can be cleared again.
  const titleSeen = async () => (await seen(ana)).find((promo) => promo.kind === 'happy_hour').title;
  assert.equal(await titleSeen(), '');
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, title: ' Late Night  Madness ' })).body.promo.rules.title, 'Late Night Madness');
  assert.equal(await titleSeen(), 'Late Night Madness');
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, title: 'x'.repeat(61) })).status, 400);

  // Both on: a deposit that fits both gets the bigger one only.
  assert.equal((await call('PUT', 'promos/happy_hour', staff, happy)).status, 200);
  assert.equal(await titleSeen(), '');
  assert.equal((await call('PUT', 'promos/first_players', staff, first)).status, 200);
  const benBefore = await points(ben);
  await deposit(ben, 100, 2000);
  await check(2700);
  assert.equal(await points(ben), benBefore + 3000);
  assert.equal(await count("promo_awards WHERE phone = ? AND status = 'given'", [ben]), 1);

  // Stopped early by a supervisor: no message.
  assert.equal((await call('PUT', 'promos/first_players', staff, { ...first, enabled: false })).status, 200);
  assert.deepEqual((await seen(ben)).map((promo) => promo.kind), ['happy_hour']);
  // Twice each: full, but it stays on, because the winner can earn again.
  assert.equal((await call('PUT', 'promos/first_players', staff, { ...first, players: 1, times: 2, points: 5000 })).status, 200);
  await deposit(dan, 100, 2800);
  await check(3500);
  assert.equal((await seen(ben)).find((promo) => promo.kind === 'first_players').placesLeft, 0);
  assert.equal(await count("notifications WHERE event_key LIKE 'promo-full:%' AND recipient_id = ?", [String(supervisor.id)]), 1);
  assert.equal((await call('PUT', 'promos/first_players', staff, { ...first, players: 1, times: 2, points: 5000, enabled: false })).status, 200);
  assert.deepEqual((await seen(dan)).find((promo) => promo.ended).mine, [{ status: 'given', points: 5000 }]);

  // The last happy hour is over: players read it at once, and at midnight it switches itself off.
  const yesterday = easternDateString(at(-86400));
  const happyId = (await one("SELECT run_id FROM promo_settings WHERE kind = 'happy_hour'")).run_id;
  await db.query("UPDATE promo_runs SET started_at = started_at - INTERVAL 3 DAY, versions = JSON_SET(versions, CONCAT('$[', JSON_LENGTH(versions) - 1, '].lastDay'), ?) WHERE id = ?", [yesterday, happyId]);
  await db.query("UPDATE promo_settings SET rules = JSON_SET(rules, '$.lastDay', ?) WHERE kind = 'happy_hour'", [yesterday]);
  assert.deepEqual((await seen(fay)).find((promo) => promo.kind === 'happy_hour'), { kind: 'happy_hour', ended: true, today: false, players: 0, mine: [] });
  await check(3560);
  assert.equal(await count("promo_settings WHERE enabled = 1"), 0);
  assert.equal(await count('notifications WHERE event_key = ? AND recipient_id = ?', [`promo-done:${happyId}`, String(supervisor.id)]), 1);
  assert.equal((await seen(fay)).filter((promo) => promo.ended).length, 2);
  // Removed from the staff's list: players no longer read that it ended either (Damian, 2026-12-31).
  const happySettings = await one("SELECT rules FROM promo_settings WHERE game_room_id = 1 AND kind = 'happy_hour'");
  await db.query("UPDATE promo_settings SET rules = JSON_SET(rules, '$.removed', true) WHERE game_room_id = 1 AND kind = 'happy_hour'");
  assert.deepEqual((await seen(fay)).filter((promo) => promo.ended).map((promo) => promo.kind), ['first_players']);
  await db.query("UPDATE promo_settings SET rules = ? WHERE game_room_id = 1 AND kind = 'happy_hour'", [typeof happySettings.rules === 'string' ? happySettings.rules : JSON.stringify(happySettings.rules)]);
  assert.equal((await call('PUT', 'promos/happy_hour', staff, happy)).status, 200);

  // No player limit: the points come with the next check, once, and a refund takes them back.
  const evaBefore = await points(eva);
  const quick = await deposit(eva, 50, 4000);
  assert.equal((await check(4030)).given, 1);
  await Promise.all([check(4040), check(4040)]);
  assert.equal(await points(eva), evaBefore + 3000);
  await db.query("UPDATE transactions SET transaction_status = 'Refunded' WHERE transaction_id = ?", [quick]);
  assert.equal((await check(4060)).takenBack, 1);
  assert.equal(await points(eva), evaBefore);
  // With a player limit the first minutes are still for checking who was first.
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...happy, players: 50 })).status, 200);
  const caraBefore = await points(cara);
  await deposit(cara, 50, 4100);
  assert.equal((await check(4130)).checking, 1);
  assert.equal(await points(cara), caraBefore);
  assert.equal((await check(4800)).given, 1);
  assert.equal(await points(cara), caraBefore + 3000);
  assert.equal((await call('PUT', 'promos/happy_hour', staff, happy)).status, 200);

  // ----- The staff's own picture behind the alert box -----
  const base = `http://127.0.0.1:${server.address().port}/api/promo-picture`;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('promo')]);
  const send = async (token, method, kind, body, type = 'image/png') => {
    const response = await fetch(`${base}/${kind}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': type } : {}) }, body });
    return { status: response.status, body: await response.json() };
  };
  const pictureOf = async () => (await seen(fay)).find((promo) => promo.kind === 'happy_hour').picture;
  assert.equal(await pictureOf(), null);
  assert.equal((await send(null, 'PUT', 'happy_hour', png)).status, 401);
  assert.equal((await send(player, 'PUT', 'happy_hour', png)).status, 403);
  assert.equal((await send(staff, 'PUT', 'nothing', png)).status, 404);
  assert.equal((await send(staff, 'PUT', 'happy_hour', 'not a picture')).status, 400);
  assert.equal((await send(staff, 'PUT', 'happy_hour', '<svg/>', 'image/svg+xml')).status, 400);
  const { picture } = (await send(staff, 'PUT', 'happy_hour', png)).body;
  assert.deepEqual(await pictureOf(), picture);
  assert.deepEqual((await call('GET', 'promos/manage', staff)).body.promos.map((promo) => promo.picture), [null, picture, null]);
  const image = await fetch(`${base}/1/happy_hour/image?v=${picture.version}`);
  assert.deepEqual([image.headers.get('content-type'), Buffer.from(await image.arrayBuffer()).equals(png)], ['image/png', true]);
  assert.equal((await fetch(`${base}/2/happy_hour/image`)).status, 404, "another room's box stays plain");
  assert.equal((await send(staff, 'DELETE', 'happy_hour')).body.picture, null);
  assert.equal(await pictureOf(), null);

  // Staff take a promo off their list: it ends, its settings and winners stay, and saving brings it back.
  const inList = async () => (await call('GET', 'promos/manage', staff)).body.promos.find((promo) => promo.kind === 'happy_hour');
  const { rules: listed } = await inList();
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...listed, lastDay: null, enabled: true })).status, 200);
  const awards = await count('promo_awards');
  assert.equal((await call('POST', 'promos/happy_hour/remove', player)).status, 403);
  assert.equal((await call('POST', 'promos/happy_hour/remove', staff)).body.code, 'STILL_ON');
  assert.deepEqual([(await inList()).removed, (await inList()).enabled], [false, true]);
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...listed, lastDay: null, enabled: false })).status, 200);
  assert.equal((await call('POST', 'promos/happy_hour/remove', staff)).status, 200);
  const gone = await inList();
  assert.deepEqual([gone.removed, gone.enabled, gone.rules], [true, false, { ...listed, lastDay: null }]);
  assert.equal(await count("promo_runs WHERE kind = 'happy_hour' AND ended_at IS NULL"), 0);
  assert.equal(await count('promo_awards'), awards);
  assert.equal((await call('PUT', 'promos/happy_hour', staff, { ...gone.rules, enabled: true })).body.promo.removed, false);

  // The login bonus: points for opening the app, for the first players only, and once in a room.
  {
    const login = async (phone) => (await call('GET', 'promos/me', signCustomerToken(phone, 1))).body.promos.find((promo) => promo.kind === 'login_bonus');
    const loginNow = async () => (await call('GET', 'promos/manage', staff)).body.promos.find((promo) => promo.kind === 'login_bonus');
    const wins = (phone) => count("promo_awards WHERE kind = 'login_bonus' AND phone = ? AND status = 'given'", [phone]);
    const switchLogin = (body) => call('PUT', 'promos/login_bonus', staff, { enabled: true, players: 2, points: 750, title: '', ...body });
    assert.equal(await login(ana), undefined, 'nothing while it is off');
    assert.equal(await wins(ana), 0);
    assert.equal((await switchLogin({ players: 0 })).status, 400);
    assert.equal((await switchLogin({ points: 0 })).status, 400);
    assert.equal((await switchLogin()).status, 200);
    const rules = require('./bonusRules');
    const free = rules.readPlayer;
    // Not loaded $25 yet: no points, no place taken, and the player reads why.
    rules.readPlayer = async (conn, phone, ...rest) => ({ ...await free(conn, phone, ...rest), ...(phone === ana ? { loaded: 5 } : {}) });
    const held = await login(ana);
    assert.deepEqual([held.held, held.placesLeft, await wins(ana)], ['locked', 2, 0]);
    rules.readPlayer = free;
    // Opened in several places at the same moment: still one time.
    const before = await points(ana);
    await Promise.all([1, 2, 3, 4].map(() => login(ana)));
    assert.deepEqual([await points(ana) - before, await wins(ana)], [750, 1]);
    const mine = await login(ana);
    assert.deepEqual([mine.placesLeft, mine.mine.map((item) => item.points)], [1, [750]]);
    // Three at once for the last place: one gets it, and it switches itself off.
    await Promise.all([ben, cara, dan].map(login));
    assert.equal(await count("promo_awards WHERE kind = 'login_bonus' AND status = 'given'"), 2);
    assert.equal((await loginNow()).enabled, false);
    assert.equal((await login(ana)).ended, true, 'players read for a day that it is over');
    assert.equal(await count("notifications WHERE recipient_role = 'supervisor' AND title = 'Login bonus is finished'") > 0, true);
    // The timed check of the deposits leaves it alone: there is no deposit that could be refunded.
    await check(2750);
    assert.equal(await wins(ana), 1);
    // Changed and on again: new places, but never a second time for the same player.
    assert.equal((await switchLogin({ players: 5, points: 100 })).status, 200);
    assert.equal(await login(ana), undefined);
    assert.equal(await wins(ana), 1);
    assert.equal((await login(eva)).mine[0].points, 100);
    // Staff see the winner, take the points back, and can undo that.
    const { runId: loginRun } = await loginNow();
    const winners = async () => (await call('GET', `promos/runs/${loginRun}`, staff)).body;
    const [winner] = (await winners()).winners;
    assert.deepEqual([winner.phone, winner.points, winner.place], [eva, 100, 1]);
    assert.equal((await call('POST', `promos/awards/${winner.id}/remove`, staff)).status, 200);
    assert.equal(await login(eva), undefined, 'does not get it again after a removal');
    assert.deepEqual([(await winners()).winners.length, (await winners()).removed.length, await wins(eva)], [0, 1, 0]);
    assert.equal((await call('POST', `promos/awards/${winner.id}/restore`, staff)).status, 200);
    assert.equal(await wins(eva), 1);
    // Fewer places than already taken: it is full, and the timed check ends it.
    assert.equal((await switchLogin({ players: 1, points: 100 })).status, 200);
    await check(2755);
    assert.equal((await loginNow()).enabled, false);
    assert.equal((await switchLogin({ players: 5, points: 100 })).status, 200);
  }

  // The same notice from two loads at the same moment: the second began before the first was saved,
  // so it cannot see that one yet. It must get it all the same, not fail.
  {
    const { createNotification } = require('./notificationService');
    const notice = { gameRoomId: 1, recipientRole: 'customer', recipientId: ana, title: 'Once', message: 'Only once.', eventKey: `promo-test-double:${start}`, metadata: { a: 1 } };
    const second = await db.getConnection();
    try {
      await second.beginTransaction();
      await second.query('SELECT COUNT(*) FROM notifications');
      const saved = await createNotification(notice);
      const again = await createNotification({ ...notice, connection: second });
      await second.commit();
      assert.deepEqual([again.id, again.metadata], [saved.id, { a: 1 }]);
    } finally {
      await second.rollback();
      second.release();
    }
    assert.equal(await count('notifications WHERE event_key = ?', [notice.eventKey]), 1);
  }

  // The platform owner switches Promos off for the room: running promos end.
  await db.query("INSERT INTO game_room_features (game_room_id, feature_key, enabled) VALUES (1, 'promos', 0) ON DUPLICATE KEY UPDATE enabled = 0");
  assert.equal((await call('GET', 'promos/me', player)).status, 403);
  await check(2760);
  assert.equal(await count('promo_settings WHERE enabled = 1'), 0);
  assert.equal(await count('promo_runs WHERE ended_at IS NULL'), 0);
  await db.query("UPDATE game_room_features SET enabled = 1 WHERE feature_key = 'promos'");
  assert.ok(await count("audit_logs WHERE action LIKE 'promo%'") >= 8);
});

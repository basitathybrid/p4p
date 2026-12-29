// End to end with a pretend Didit: only runs with ID_CHECK_IT=1, NODE_ENV=test and a database
// named *_test that has been migrated. Nothing is sent to Didit.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const ready = process.env.ID_CHECK_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('ID check, from the button to a verified birthday', { skip: !ready && 'needs ID_CHECK_IT=1 and a *_test database' }, async (t) => {
  Object.assign(process.env, { JWT_SECRET: 'id-check-secret', DIDIT_API_KEY: 'sk_test_x', DIDIT_WORKFLOW_ID: 'flow', DIDIT_WEBHOOK_SECRET: 'hook' });
  const sessions = new Map();
  const deleted = new Set();
  const asked = [];
  const PHOTO = Buffer.from([255, 216, 255, 224, 1, 2, 3]);
  const realFetch = global.fetch;
  let down = false;
  global.fetch = async (url, options = {}) => {
    const address = String(url);
    if (address.startsWith('http://127.0.0.1')) return realFetch(url, options);
    if (down) throw new Error('no answer');
    if (address === 'https://media.test/front.jpg') return new Response(PHOTO);
    assert.ok(address.startsWith('https://verification.didit.me/v3/'), address);
    asked.push({ address, body: options.body });
    if (options.method === 'POST') {
      const id = crypto.randomUUID();
      sessions.set(id, { status: 'Not Started' });
      return Response.json({ session_id: id, url: `https://verify.didit.me/session/${id}` }, { status: 201 });
    }
    const id = address.match(/session\/([0-9a-f-]{36})\//)[1];
    if (options.method === 'DELETE') { deleted.add(id); return Response.json({}); }
    return Response.json(sessions.get(id));
  };
  const db = require('./db');
  // Not about the $25 rules (bonusRulesIntegration.test.js): every player may have everything.
  require('./bonusRules').readPlayer = async () => ({ loaded: 25, byHand: false, tier: 'Gold', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 1000 });
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken, signBasicUserToken } = require('./auth');
  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const PEOPLE = { '12125550181': 'Ann Smith', '12125550182': 'Ben Jones', '12125550183': 'Cara Lane', '12125550184': 'Dan Ford', '12125550185': 'Eve Hart', '12125550186': 'Fay Wood' };
  const [ANN, BEN, CARA, DAN, EVE, FAY] = Object.keys(PEOPLE);
  const clean = async () => {
    for (const table of ['birthday_id_checks', 'birthday_freeplay_grants', 'customer_birthdays', 'birthday_verifications']) await db.query(`DELETE FROM ${table} WHERE customer_phone IN (?)`, [Object.keys(PEOPLE)]);
    await db.query("DELETE FROM notifications WHERE event_key LIKE 'birthday-%'");
    await db.query('DELETE FROM applications WHERE phone IN (?)', [Object.keys(PEOPLE)]);
    await db.query('DELETE FROM customers WHERE phone IN (?)', [Object.keys(PEOPLE)]);
  };
  await clean();
  for (const [phone, name] of Object.entries(PEOPLE)) {
    await db.query("INSERT INTO customers (phone, password_hash) VALUES (?, 'x')", [phone]);
    await db.query("INSERT INTO applications (phone, game_room_id, name, email, profile_id, status, submitted_at) VALUES (?, 1, ?, ?, ?, 'approved', NOW())", [phone, name, `${phone}@example.test`, `it-${phone}`]);
  }
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-idcheck', 'it-idcheck@example.test', 'x', 'IT Super', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  const staff = signSupervisorToken({ id: (await one("SELECT id FROM supervisors WHERE username = 'it-idcheck'")).id, username: 'it-idcheck', name: 'IT Super', gameRoomId: 1 });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { global.fetch = realFetch; server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await clean(); await db.end(); });
  const call = async (method, path, token, body, headers = {}) => {
    const response = await realFetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Origin: 'https://site.test', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const tell = (id, status, secret = 'hook') => {
    const body = JSON.stringify({ webhook_type: 'status.updated', session_id: id, status, decision: { id_verifications: [{ full_name: 'Not To Be Trusted', date_of_birth: '1950-01-01' }] } });
    return call('POST', '/didit/webhook', null, body, { 'X-Timestamp': String(Math.floor(Date.now() / 1000)), 'X-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex') });
  };
  const document = (name, more = {}) => ({ full_name: name, date_of_birth: '1990-02-03', issuing_state: 'USA', document_type: 'Passport', expiration_date: '2099-01-01', front_image: 'https://media.test/front.jpg', ...more });
  const start = async (phone) => {
    const answer = await call('POST', '/birthday/me/id-check/start', signCustomerToken(phone, 1));
    assert.equal(answer.status, 201, JSON.stringify(answer.body));
    return answer.body.url.split('/').at(-1);
  };
  const until = async (check) => { for (let i = 0; i < 60; i += 1) { if (await check()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const me = async (phone) => (await call('GET', '/birthday/me', signCustomerToken(phone, 1))).body;

  // Everything matches: verified by itself, from Didit's own answer and not from the message.
  assert.deepEqual((await me(ANN)).idCheck, { test: true, checking: false });
  const ann = await start(ANN);
  assert.ok(!asked.some(({ body }) => String(body).includes(ANN)), 'no phone number goes to Didit');
  assert.equal((await tell(ann, 'Approved', 'wrong')).status, 401);
  assert.equal((await tell(ann, 'Approved')).status, 200);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await me(ANN)).status, 'none', 'Didit itself says it is not finished');
  sessions.set(ann, { status: 'Approved', id_verifications: [document('ANN MARIE SMITH')] });
  await Promise.all([tell(ann, 'Approved'), tell(ann, 'Approved'), call('POST', '/birthday/me/id-check/refresh', signCustomerToken(ANN, 1))]);
  assert.ok(await until(async () => (await me(ANN)).status === 'verified'));
  assert.equal((await me(ANN)).dateOfBirth, '1990-02-03');
  assert.ok(await until(() => deleted.has(ann)), 'removed at Didit');
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM birthday_verifications WHERE customer_phone = ?', [ANN])).n), 1, 'once');
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND title LIKE 'Birthday verified%'", [ANN])).n), 1);
  assert.equal((await call('POST', '/birthday/me/id-check/start', signCustomerToken(ANN, 1))).status, 409);

  // Another name on the ID: a supervisor decides, with the photo, and then the photo goes.
  const ben = await start(BEN);
  sessions.set(ben, { status: 'Approved', id_verifications: [document('Benjamin Other')] });
  const back = (await call('POST', '/birthday/me/id-check/refresh?status=Approved', signCustomerToken(BEN, 1))).body;
  assert.deepEqual([back.status, back.name], ['pending', 'Ben Jones']);
  assert.ok(await until(() => deleted.has(ben)));
  const [waiting] = (await call('GET', '/birthday/verifications', staff)).body.verifications.filter((row) => row.phone === BEN);
  assert.deepEqual([waiting.idName, waiting.checkNote, waiting.hasImage, waiting.checkedWith], ['Benjamin Other', 'The name on the ID is different.', true, 'didit']);
  const basic = (await call('GET', '/birthday/verifications', signBasicUserToken({ id: 1, username: 'b', name: 'B', gameRoomId: 1 }))).body;
  if (basic?.verifications) assert.ok(basic.verifications.every((row) => !('idName' in row)), 'staff do not see what is on the ID');
  assert.equal((await call('POST', `/birthday/verifications/${waiting.id}/approve`, staff, JSON.stringify({ usId: true, nameMatches: true, dobMatches: true }))).status, 200);
  assert.equal((await me(BEN)).status, 'verified');
  assert.equal((await one('SELECT image_data FROM birthday_verifications WHERE id = ?', [waiting.id])).image_data, null);

  // Only the location is missing: verified by itself. A doubt about the selfie: a supervisor reads why.
  const clear = { liveness_checks: [{ status: 'Approved' }], face_matches: [{ status: 'Approved' }] };
  const doubtful = (step, risk) => ({ [step]: [{ status: 'In Review', warnings: [{ risk, log_type: 'warning' }] }] });
  for (const [phone, name, more, status] of [[EVE, 'Eve Hart', doubtful('geolocation_checks', 'LOCATION_PERMISSION_DENIED'), 'verified'], [FAY, 'Fay Wood', doubtful('face_matches', 'LOW_FACE_MATCH_SIMILARITY'), 'pending']]) {
    const id = await start(phone);
    sessions.set(id, { status: 'In Review', id_verifications: [document(name, { status: 'Approved' })], ...clear, ...more });
    assert.equal((await call('POST', '/birthday/me/id-check/refresh?status=In+Review', signCustomerToken(phone, 1))).body.status, status, name);
  }
  assert.match((await call('GET', '/birthday/verifications', staff)).body.verifications.find((row) => row.phone === FAY).checkNote, /^The selfie may not be the person on the ID\. You cannot see the selfie here/);
  assert.deepEqual((await db.query('SELECT outcome, reasons FROM birthday_id_checks WHERE customer_phone IN (?) ORDER BY id', [[EVE, FAY]]))[0].map((row) => [row.outcome, row.reasons]), [['approve', 'LOCATION_PERMISSION_DENIED'], ['review', 'LOW_FACE_MATCH_SIMILARITY']]);

  // Declined: they hear why, can try again, and only a few times a day.
  for (let i = 0; i < 3; i += 1) {
    const cara = await start(CARA);
    sessions.set(cara, { status: 'Declined', id_verifications: [i ? document('Cara Lane', { warnings: [{ risk: 'DOCUMENT_EXPIRED' }] }) : {}] });
    assert.equal((await call('POST', '/birthday/me/id-check/refresh', signCustomerToken(CARA, 1))).body.status, 'rejected');
  }
  assert.match((await me(CARA)).rejectReason, /expired/i);
  assert.equal((await call('POST', '/birthday/me/id-check/start', signCustomerToken(CARA, 1))).status, 429);

  // Didit not answering: a plain message, and an open check waits.
  const dan = await start(DAN);
  down = true;
  const waitingDan = (await call('POST', '/birthday/me/id-check/refresh?status=Approved', signCustomerToken(DAN, 1))).body;
  assert.deepEqual([waitingDan.status, waitingDan.idCheck.checking], ['none', true]);
  assert.equal((await call('POST', '/birthday/me/id-check/start', signCustomerToken(DAN, 1))).status, 502);
  down = false;
  assert.equal((await call('POST', '/birthday/me/id-check/refresh?status=In+Progress', signCustomerToken(DAN, 1))).body.idCheck.checking, false, 'came back early: the button again');
  sessions.set(dan, { status: 'Approved', id_verifications: [document('Dan Ford', { date_of_birth: '2015-01-01' })] });
  const young = (await call('POST', '/birthday/me/id-check/refresh', signCustomerToken(DAN, 1))).body;
  assert.equal(young.status, 'rejected');
  assert.match(young.rejectReason, /18/);

  // While the ID check is on it is the only way; without the keys, only the photo upload is offered.
  const upload = () => call('POST', '/birthday/me/verification?dob=1990-02-03&idType=passport', signCustomerToken(DAN, 1), 'not a photo', { 'Content-Type': 'image/png' });
  const refused = await upload();
  assert.deepEqual([refused.status, refused.body.code], [403, 'USE_ID_CHECK']);
  delete process.env.DIDIT_API_KEY;
  assert.equal((await upload()).body.code, 'VALIDATION_ERROR');
  assert.equal((await me(DAN)).idCheck, null);
  assert.equal((await call('POST', '/birthday/me/id-check/start', signCustomerToken(DAN, 1))).status, 503);
});

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'staff-test-secret';

const db = require('./db');
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
const { signSupervisorToken, signBasicUserToken } = require('./auth');

// A small in-memory copy of the two staff tables and the audit log, for two game rooms.
function fakeDatabase() {
  const tables = {
    supervisors: [
      { id: 1, full_name: 'Room One Master', username: 'master1', email: 'm1@example.test', is_master: 1, is_active: 1, game_room_id: 1 },
      { id: 2, full_name: 'Room One Helper', username: 'helper1', email: 'h1@example.test', is_master: 0, is_active: 1, game_room_id: 1 },
      { id: 3, full_name: 'Room Two Master', username: 'master2', email: 'm2@example.test', is_master: 1, is_active: 1, game_room_id: 2 },
      { id: 4, full_name: 'Room Two Helper', username: 'helper2', email: 'h2@example.test', is_master: 0, is_active: 1, game_room_id: 2 },
    ],
    basic_users: [
      { id: 1, full_name: 'Room One Basic', username: 'basic1', email: 'b1@example.test', is_active: 1, game_room_id: 1 },
      { id: 2, full_name: 'Room Two Basic', username: 'basic2', email: 'b2@example.test', is_active: 1, game_room_id: 2 },
    ],
  };
  const audit = [];
  const notices = [];
  const tableOf = (sql) => (sql.includes('basic_users') ? 'basic_users' : 'supervisors');
  const withRow = (row, table) => ({ ...row, is_master: table === 'supervisors' ? row.is_master : 0, created_at: new Date('2026-12-01') });

  async function answer(sql, params = []) {
    if (sql.includes('INSERT INTO audit_logs')) { audit.push(params); return [{ insertId: audit.length }]; }
    if (sql.includes('audit_logs')) return [[]];
    if (sql.startsWith('SELECT (is_master = 1 OR is_platform_owner = 1) AS is_master FROM supervisors')) {
      return [tables.supervisors.filter((r) => r.id === params[0] && r.game_room_id === params[1] && r.is_active)];
    }
    if (sql.startsWith('SELECT is_platform_owner FROM supervisors')) return [tables.supervisors.filter((r) => r.id === Number(params[0]) && r.is_active)];
    if (sql.includes('AS found FROM supervisors') || sql.includes('AS found FROM basic_users')) {
      const t = tableOf(sql);
      return [tables[t].filter((r) => r.id === Number(params[0]) && r.game_room_id === params[1] && r.is_active).map((r) => ({ found: 1, messenger_only: r.messenger_only }))];
    }
    if (sql.includes('SELECT 1 AS taken')) {
      const [username, email] = params.map((p) => String(p).toLowerCase());
      const all = [...tables.supervisors, ...tables.basic_users];
      return [all.some((r) => r.username.toLowerCase() === username || r.email.toLowerCase() === email) ? [{ taken: 1 }] : []];
    }
    if (sql.startsWith('INSERT INTO supervisors') || sql.startsWith('INSERT INTO basic_users')) {
      const t = tableOf(sql);
      const id = Math.max(...tables[t].map((r) => r.id)) + 1;
      const [fullName, username, email, passwordHash] = params;
      const [isMaster, gameRoomId, messengerOnly] = t === 'supervisors' ? [params[4], params[5]] : [0, params[4], params[5]];
      tables[t].push({ id, full_name: fullName, username, email, password_hash: passwordHash, is_master: isMaster, is_active: 1, game_room_id: gameRoomId, messenger_only: messengerOnly });
      return [{ insertId: id }];
    }
    if (/^\s*SELECT id, full_name/.test(sql) && sql.includes('WHERE id = ? AND game_room_id = ?')) {
      const t = tableOf(sql);
      return [tables[t].filter((r) => r.id === params[0] && r.game_room_id === params[1]).map((r) => withRow(r, t))];
    }
    if (/^\s*SELECT id, full_name/.test(sql) && sql.includes('WHERE game_room_id = ?')) {
      const t = tableOf(sql);
      return [tables[t].filter((r) => r.game_room_id === params[0]).map((r) => withRow(r, t))];
    }
    if (sql.startsWith('UPDATE supervisors') || sql.startsWith('UPDATE basic_users')) {
      const t = tableOf(sql);
      const row = tables[t].find((r) => r.id === params[1] && r.game_room_id === params[2]);
      if (row && sql.includes('password_hash')) row.password_hash = params[0];
      if (row && sql.includes('is_active')) row.is_active = params[0];
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (sql.startsWith('SELECT profile_image_key FROM')) {
      const t = tableOf(sql);
      return [tables[t].filter((r) => r.id === params[0] && r.game_room_id === params[1]).map((r) => ({ profile_image_key: r.profile_image_key || null }))];
    }
    if (sql.startsWith('DELETE FROM supervisors') || sql.startsWith('DELETE FROM basic_users')) {
      const t = tableOf(sql);
      const before = tables[t].length;
      tables[t] = tables[t].filter((r) => !(r.id === params[0] && r.game_room_id === params[1]));
      return [{ affectedRows: before - tables[t].length }];
    }
    if (sql.startsWith('DELETE FROM notifications')) { notices.push(params); return [{ affectedRows: 0 }]; }
    if (sql.startsWith('SELECT name, room_code FROM game_rooms WHERE id = ?')) {
      return [[{ name: `Room ${params[0]}`, room_code: `700000${params[0]}` }]];
    }
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('GET_LOCK') || sql.includes('RELEASE_LOCK')) return [[{ locked: 1 }]];
    throw new Error(`unexpected query: ${sql}`);
  }

  const connection = {
    query: answer,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };
  const original = { query: db.query, getConnection: db.getConnection };
  db.query = answer;
  db.getConnection = async () => connection;
  return { tables, audit, notices, restore: () => Object.assign(db, original) };
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await fn(`http://127.0.0.1:${server.address().port}/api/staff`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const sup = (id, room) => signSupervisorToken({ id, name: `S${id}`, username: `s${id}`, gameRoomId: room });
const call = async (url, token, method = 'GET', body) => {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, json: await response.json() };
};

test("a room's master sees only their own room's staff", async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const r = await call(base, sup(1, 1));
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.staff.map((s) => s.username).sort(), ['basic1', 'helper1', 'master1']);
      assert.equal(r.json.staff.find((s) => s.username === 'master1').isYou, true);
      const other = await call(base, sup(3, 2));
      assert.deepEqual(other.json.staff.map((s) => s.username).sort(), ['basic2', 'helper2', 'master2']);
    });
  } finally {
    fake.restore();
  }
});

test('staff who are not masters cannot open the staff page', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      assert.equal((await call(base, sup(2, 1))).status, 403);
      const basic = signBasicUserToken({ id: 1, name: 'B', username: 'basic1', gameRoomId: 1 });
      assert.equal((await call(base, basic)).status, 403);
    });
  } finally {
    fake.restore();
  }
});

test("a new staff account always belongs to the master's own room", async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const r = await call(base, sup(3, 2), 'POST', { role: 'basic', name: 'New Basic', username: 'newbasic', email: 'NEW@example.test', gameRoomId: 1 });
      assert.equal(r.status, 201);
      assert.ok(r.json.temporaryPassword.length >= 12);
      const created = fake.tables.basic_users.find((u) => u.username === 'newbasic');
      assert.equal(created.game_room_id, 2, 'a room ID sent in the request is ignored');
      assert.equal(created.email, 'new@example.test');
      assert.notEqual(created.password_hash, r.json.temporaryPassword, 'only a hash is stored');
      const sup2 = await call(base, sup(3, 2), 'POST', { role: 'supervisor', name: 'New Sup', username: 'newsup', email: 'ns@example.test' });
      assert.equal(sup2.status, 201);
      assert.equal(fake.tables.supervisors.find((u) => u.username === 'newsup').is_master, 0, 'new supervisors are never masters');
      assert.equal(fake.audit.length, 2);
    });
  } finally {
    fake.restore();
  }
});

test('a username or email used by any staff account, in any room, is refused', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      let r = await call(base, sup(3, 2), 'POST', { role: 'supervisor', name: 'Copy', username: 'HELPER1', email: 'x@example.test' });
      assert.equal(r.status, 409);
      r = await call(base, sup(3, 2), 'POST', { role: 'basic', name: 'Copy', username: 'unique1', email: 'b1@example.test' });
      assert.equal(r.status, 409);
      r = await call(base, sup(3, 2), 'POST', { role: 'basic', name: 'Digits', username: '5551234567', email: 'd@example.test' });
      assert.equal(r.status, 400, 'a username of digits only looks like a phone number');
      r = await call(base, sup(3, 2), 'POST', { role: 'master', name: 'Nope', username: 'nope', email: 'n@example.test' });
      assert.equal(r.json.code, 'GRANDMASTER_ONLY', 'a master cannot add another master');
      assert.ok(!fake.tables.supervisors.some((u) => u.username === 'nope'));
    });
  } finally {
    fake.restore();
  }
});

test("a master cannot reset or switch off another room's staff, or a master account", async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      assert.equal((await call(`${base}/supervisor/2/reset-password`, sup(3, 2), 'POST')).status, 404);
      assert.equal((await call(`${base}/basic/1/active`, sup(3, 2), 'PUT', { active: false })).status, 404);
      assert.equal((await call(`${base}/supervisor/3/active`, sup(3, 2), 'PUT', { active: false })).status, 403, 'not their own master account');
      assert.equal((await call(`${base}/supervisor/1/reset-password`, sup(3, 2), 'POST')).status, 404);
      assert.equal(fake.tables.supervisors.find((u) => u.id === 2).is_active, 1);
      assert.equal(fake.tables.basic_users.find((u) => u.id === 1).is_active, 1);
    });
  } finally {
    fake.restore();
  }
});

test('a switched-off account stops working at once, and works again when switched back on', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const helperToken = sup(4, 2);
      // A helper (not a master) gets "masters only" while switched on, and "switched off" after.
      const notices = base;
      assert.equal((await call(notices, helperToken)).status, 403);
      let r = await call(`${base}/supervisor/4/active`, sup(3, 2), 'PUT', { active: false });
      assert.equal(r.status, 200);
      assert.equal(r.json.staff.isActive, false);
      r = await call(notices, helperToken);
      assert.equal(r.status, 401);
      assert.equal(r.json.code, 'ACCOUNT_OFF');
      await call(`${base}/supervisor/4/active`, sup(3, 2), 'PUT', { active: true });
      assert.equal((await call(notices, helperToken)).status, 403);
    });
  } finally {
    fake.restore();
  }
});

test('resetting a password gives a new temporary password and stores only its hash', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const r = await call(`${base}/basic/2/reset-password`, sup(3, 2), 'POST');
      assert.equal(r.status, 200);
      const row = fake.tables.basic_users.find((u) => u.id === 2);
      assert.ok(row.password_hash && row.password_hash !== r.json.temporaryPassword);
      assert.ok(require('bcryptjs').compareSync(r.json.temporaryPassword, row.password_hash));
    });
  } finally {
    fake.restore();
  }
});

test("a master deletes their own room's staff, but not other rooms' staff, masters or themselves", async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      assert.equal((await call(`${base}/supervisor/2`, sup(3, 2), 'DELETE')).status, 404, "another room's supervisor");
      assert.equal((await call(`${base}/basic/1`, sup(3, 2), 'DELETE')).status, 404, "another room's basic user");
      assert.equal((await call(`${base}/supervisor/3`, sup(3, 2), 'DELETE')).status, 403, 'their own master account');
      assert.equal((await call(`${base}/supervisor/4`, sup(4, 2), 'DELETE')).status, 403, 'a helper cannot delete anyone');
      assert.equal(fake.tables.supervisors.length, 4);
      assert.equal(fake.tables.basic_users.length, 2);

      const helperToken = sup(4, 2);
      let r = await call(`${base}/supervisor/4`, sup(3, 2), 'DELETE');
      assert.equal(r.status, 200);
      r = await call(`${base}/basic/2`, sup(3, 2), 'DELETE');
      assert.equal(r.status, 200);
      assert.deepEqual(fake.tables.supervisors.map((u) => u.id), [1, 2, 3]);
      assert.deepEqual(fake.tables.basic_users.map((u) => u.id), [1]);
      assert.deepEqual(fake.notices[0], ['supervisor', '4', 2], 'their notices go too');
      assert.equal(fake.audit.length, 2, 'each deletion is in the audit log');
      r = await call(base, helperToken);
      assert.equal(r.status, 401, 'a deleted account is signed out at once');
      assert.equal((await call(`${base}/supervisor/4`, sup(3, 2), 'DELETE')).status, 404, 'already gone');
    });
  } finally {
    fake.restore();
  }
});

test("a master gets their own room's player link; other staff get nothing", async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      let r = await call(`${base}/room-link`, sup(3, 2));
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.room, { name: 'Room 2', roomCode: '7000002' });
      r = await call(`${base}/room-link`, sup(1, 1));
      assert.equal(r.json.room.roomCode, '7000001');
      assert.equal((await call(`${base}/room-link`, sup(4, 2))).status, 403);
    });
  } finally {
    fake.restore();
  }
});

test('what a basic user may open: only what is chosen, and nothing unknown', () => {
  const { AREAS, MANAGE, USUAL, mayManage, mayOpen, readAreas, storedAreas, toColumns, effectiveAreas } = require('./staffAccess');
  const opens = {
    players: ['basic/customers', 'supervisor/customers?q=1', 'bonus/players/1919', 'internal/customers/1919/profile?page=1'],
    edit_players: ['review/applications/1919', 'internal/customers/1919/status'],
    approve_players: ['basic/approvals', 'basic/approvals/1919/decision'],
    tiers: ['tier-thresholds'],
    game_credit: ['game-credit/config'],
    missions: ['supervisor/missions'],
    birthday: ['birthday/freeplay', 'birthday/birthdays'],
    ids: ['birthday/verifications', 'birthday/verifications/1/image'],
    chat: ['support/conversations', 'basic/push'],
  };
  assert.deepEqual([...Object.keys(opens), ...Object.keys(MANAGE)], AREAS);
  for (const area of Object.keys(opens)) {
    for (const [other, paths] of Object.entries(opens)) for (const path of paths) assert.equal(mayOpen([area], `/api/${path}`), area === other, `${area}: ${path}`);
    for (const path of ['auth/session', 'features', 'basic/profile', 'basic/summary', 'notifications']) assert.equal(mayOpen([area], `/api/${path}`), true);
  }
  for (const path of ['staff', 'staff/basic/1/access', 'supervisor/anything', 'supervisor/game-rooms', 'supervisor/gameroom-requests', 'supervisor/profile', 'supervisor/uploads', 'payfe-sync', 'something-new', 'birthday']) assert.equal(mayOpen(AREAS, `/api/${path}`), false, path);
  // A supervisor's or master's work: only when it was ticked, and each box opens its own.
  assert.equal(mayManage(null, '/api/game-credit/requests'), false);
  assert.equal(mayManage(USUAL, '/api/game-credit/config'), false, 'seeing the settings is not changing them');
  assert.equal(mayManage(['credit_requests'], '/api/game-credit/requests/5/complete'), true);
  assert.equal(mayManage(['credit_requests'], '/api/game-credit/config'), false);
  assert.equal(mayManage(['community'], '/api/feed/manage/rewards/5/stop'), false);
  assert.equal(readAreas(['players', 'manage_players']), null, 'full control needs changing them too');
  assert.equal(readAreas([]), null);
  assert.equal(readAreas(['staff']), null);
  assert.equal(readAreas(['edit_players', 'chat']), null, 'changing players needs seeing them');
  assert.deepEqual(readAreas(['chat', 'players']), ['players', 'chat']);
  assert.deepEqual(toColumns(['chat']), { messengerOnly: 1, accessAreas: null });
  assert.deepEqual(toColumns(USUAL), { messengerOnly: 0, accessAreas: null });
  assert.deepEqual([USUAL.includes('approve_players'), effectiveAreas({ access_areas: null })], [false, USUAL], 'approving is never given by itself');
  assert.equal(toColumns(AREAS).accessAreas, AREAS.join(','));
  assert.equal(storedAreas({ access_areas: null }), null);
  for (const areas of [['chat'], AREAS, USUAL, ['approve_players'], ['players', 'tiers']]) {
    const kept = toColumns(areas);
    assert.deepEqual(effectiveAreas({ messenger_only: kept.messengerOnly, access_areas: kept.accessAreas }), areas);
  }
});

test('a messenger-only account can use the chat and its own profile, and nothing else', async () => {
  const fake = fakeDatabase();
  try {
    await withServer(async (base) => {
      const made = await call(base, sup(1, 1), 'POST', { role: 'messenger', name: 'New Helper', username: 'va1', email: 'va1@example.test' });
      assert.equal(made.status, 201);
      assert.deepEqual([made.json.staff.role, made.json.staff.messengerOnly], ['basic', true]);
      const { id } = made.json.staff;
      const token = signBasicUserToken({ id, name: 'New Helper', username: 'va1', gameRoomId: 1 });
      const api = base.replace('/staff', '');
      assert.equal((await call(`${api}/auth/session`, token)).json.messengerOnly, true);
      // Every address in index.js that staff can open, so a new one cannot be forgotten here.
      const source = require('node:fs').readFileSync(require.resolve('./index'), 'utf8');
      const paths = [...source.matchAll(/^app\.get\(\[?'\/api\/((?:basic|supervisor|customers|birthday)\/[^']+)'/gm)].map((m) => m[1].replace(/:\w+/g, '1'));
      assert.ok(paths.length > 8, 'the addresses were found');
      for (const path of [...paths, 'birthday/verifications', 'birthday/freeplay', 'bonus/players/1', 'staff', 'signup-problems']) {
        if (/^basic\/profile/.test(path)) continue;
        const refused = await fetch(`${api}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(refused.status, 403, path);
        await refused.text();
      }
      assert.equal((await call(`${api}/basic/customers`, token)).json.code, 'MESSENGER_ONLY');
      assert.notEqual((await call(`${api}/support/conversations`, token)).json.code, 'MESSENGER_ONLY');
      const usual = signBasicUserToken({ id: 1, name: 'B', username: 'basic1', gameRoomId: 1 });
      assert.equal((await call(`${api}/auth/session`, usual)).json.messengerOnly, undefined);
      assert.notEqual((await call(`${api}/basic/customers`, usual)).json.code, 'MESSENGER_ONLY');
    });
  } finally {
    fake.restore();
  }
});

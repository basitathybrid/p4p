const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'community-name-test-secret';

const db = require('./db');
const { app } = require('./index');
const { signSupervisorToken, signCustomerToken } = require('./auth');
// These tests are not about room membership: every player sign-in counts as a member.
require('./gameRooms').isActiveMember = async () => true;

// A tiny fake database: who is master, and the saved community name.
function fakeDatabase({ masterIds = [1], name = '' } = {}) {
  const state = { name, audits: [] };
  async function query(sql, params = []) {
    if (sql.includes('FROM supervisors')) return [[{ is_master: masterIds.includes(Number(params[0])) ? 1 : 0 }]];
    if (sql.includes('FROM site_settings')) return [[...(state.name ? [{ setting_value: state.name }] : [])]];
    // params: game room, setting key, value, updated by.
    if (sql.includes('INSERT INTO site_settings')) { state.name = params[2]; return [{ affectedRows: 1 }]; }
    if (sql.includes('FROM home_banners')) return [[]];
    if (sql.includes('INSERT INTO audit_logs')) { state.audits.push(params); return [{ affectedRows: 1 }]; }
    throw new Error(`Unexpected query: ${sql}`);
  }
  return {
    state,
    install() {
      const original = { query: db.query, getConnection: db.getConnection };
      db.query = query;
      db.getConnection = async () => ({ query, async beginTransaction() {}, async commit() {}, async rollback() {}, release() {} });
      return () => Object.assign(db, original);
    },
  };
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try { return await fn(`http://127.0.0.1:${server.address().port}/api/banners`); } finally { server.close(); }
}

function put(base, token, body) {
  return fetch(`${base}/manage/community-name`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

test('master saves the community name, it is tidied, audited and shown to players', async () => {
  const fake = fakeDatabase();
  const restore = fake.install();
  try {
    await withServer(async (base) => {
      const master = signSupervisorToken({ id: 1, name: 'Damian', username: 'damian' });
      const response = await put(base, master, { name: '  BamBam\n  Games ' });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).communityName, 'BamBam Games');
      assert.equal(fake.state.audits.length, 1);

      const again = await put(base, master, { name: 'BamBam Games' });
      assert.equal(again.status, 200);
      assert.equal(fake.state.audits.length, 1, 'saving the same name again is not audited twice');

      const list = await fetch(base, { headers: { Authorization: `Bearer ${signCustomerToken('15550000002')}` } });
      assert.equal(list.status, 200);
      assert.equal((await list.json()).communityName, 'BamBam Games');
    });
  } finally {
    restore();
  }
});

test('only the master account can change the community name', async () => {
  const fake = fakeDatabase({ name: 'BamBam Games' });
  const restore = fake.install();
  try {
    await withServer(async (base) => {
      const other = signSupervisorToken({ id: 7, name: 'Jordan Lee', username: 'jordan' });
      const response = await put(base, other, { name: 'Hacked' });
      assert.equal(response.status, 403);
      assert.equal(fake.state.name, 'BamBam Games');
    });
  } finally {
    restore();
  }
});

test('too long or missing names are refused; empty clears it', async () => {
  const fake = fakeDatabase({ name: 'BamBam Games' });
  const restore = fake.install();
  try {
    await withServer(async (base) => {
      const master = signSupervisorToken({ id: 1, name: 'Damian', username: 'damian' });
      assert.equal((await put(base, master, { name: 'x'.repeat(41) })).status, 400);
      assert.equal((await put(base, master, {})).status, 400);
      assert.equal(fake.state.name, 'BamBam Games');
      const cleared = await put(base, master, { name: '   ' });
      assert.equal(cleared.status, 200);
      assert.equal(fake.state.name, '');
    });
  } finally {
    restore();
  }
});

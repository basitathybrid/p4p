const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const db = require('./db');
const { signSupervisorToken } = require('./auth');
const { cleanOrder, MAX_GAMES } = require('./gameOrder');

test('only a clean list of games is accepted', () => {
  assert.deepEqual(cleanOrder(['magic-city', 'golden-dragon']), ['magic-city', 'golden-dragon']);
  for (const bad of [null, [], 'magic-city', ['a', 'a'], ['a,b'], ['A b'], [''], [5], [null], ['x'.repeat(23)], Array.from({ length: MAX_GAMES + 1 }, (_, i) => `g${i}`)]) {
    assert.equal(cleanOrder(bad), null, JSON.stringify(bad));
  }
  const longest = Array.from({ length: MAX_GAMES }, (_, i) => `${i}`.padStart(22, 'g'));
  assert.ok(cleanOrder(longest).join(',').length <= 500, 'fits in the settings table');
});

test("only the room's master account arranges the games, and only for its own room", async () => {
  const original = { query: db.query, getConnection: db.getConnection };
  const saved = new Map([['1', 'golden-dragon,magic-city']]);
  const audit = [];
  db.query = async (sql, params = []) => {
    if (sql.includes('FROM site_settings')) return [saved.has(String(params[0])) && params[1] === 'games_order' ? [{ setting_value: saved.get(String(params[0])) }] : []];
    if (sql.includes('INSERT INTO site_settings')) { saved.set(String(params[0]), params[2]); return [{}]; }
    if (sql.includes('audit')) { audit.push(params); return [{}]; }
    if (sql.includes('is_active = 1')) return [[{ id: params[0], is_master: Number(params[0]) === 3 ? 1 : 0, full_name: 'Boss', username: 'boss', game_room_id: 2 }]];
    return [[]];
  };
  db.getConnection = async () => ({ query: db.query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} });
  const { app } = require('./index');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/games/manage/order`;
  const as = (id) => ({ Authorization: `Bearer ${signSupervisorToken({ id, name: 'Boss', username: 'boss', gameRoomId: 2 })}`, 'Content-Type': 'application/json' });
  const put = (id, order) => fetch(url, { method: 'PUT', headers: as(id), body: JSON.stringify({ order }) });
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await put(4, ['magic-city'])).status, 403, 'another supervisor cannot');
    assert.deepEqual((await (await fetch(url, { headers: as(3) })).json()).order, [], 'the order of room 1 is not shown to room 2');
    assert.equal((await put(3, ['magic-city', 'magic-city'])).status, 400);
    const response = await put(3, ['magic-city', 'golden-dragon']);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).order, ['magic-city', 'golden-dragon']);
    assert.equal(saved.get('2'), 'magic-city,golden-dragon');
    assert.equal(saved.get('1'), 'golden-dragon,magic-city', 'room 1 stays as it was');
    assert.equal(audit.length, 1, 'written in the audit log');
  } finally {
    server.close();
    Object.assign(db, original);
  }
});

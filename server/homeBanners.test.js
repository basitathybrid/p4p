const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const db = require('./db');
const { signCustomerToken, signSupervisorToken } = require('./auth');
require('./gameRooms').isActiveMember = async () => true;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CHANGED = new Date('2026-12-20T10:00:00Z');
const BANNERS = [
  { id: 5, game_room_id: 2, is_active: 0, image_type: 'image/png', image_data: PNG, updated_at: CHANGED, sort_order: 1 },
  { id: 6, game_room_id: 2, is_active: 1, image_type: 'image/png', image_data: PNG, updated_at: CHANGED, sort_order: 2 },
];

test("a hidden banner's picture is only served to its own room's signed address", async () => {
  const original = db.query;
  db.query = async (sql, params = []) => {
    if (sql.includes('FROM home_banners WHERE id = ?')) return [BANNERS.filter((b) => b.id === Number(params[0]))];
    if (sql.includes('FROM home_banners WHERE game_room_id = ?')) {
      return [BANNERS.filter((b) => b.game_room_id === params[0]).map((b) => ({ ...b, bytes: b.image_data.length, created_by: 'Boss', created_at: CHANGED }))];
    }
    if (sql.includes('is_active = 1')) return [[{ id: 3, is_master: 1, full_name: 'Room Two Boss', username: 'room2boss', game_room_id: 2 }]];
    return [[]];
  };
  const { app } = require('./index');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let response = await fetch(`${base}/api/banners/5/image`);
    assert.equal(response.status, 404, 'guessing a hidden banner number shows nothing');
    response = await fetch(`${base}/api/banners/5/image?v=${CHANGED.getTime()}`);
    assert.equal(response.status, 404, 'the time alone is not enough');

    const boss = signSupervisorToken({ id: 3, name: 'Room Two Boss', username: 'room2boss', gameRoomId: 2 });
    const manage = await (await fetch(`${base}/api/banners/manage`, { headers: { Authorization: `Bearer ${boss}` } })).json();
    const hidden = manage.banners.find((b) => b.id === 5);
    assert.ok(hidden, JSON.stringify(manage));
    response = await fetch(`${base}/api/banners/5/image?v=${encodeURIComponent(hidden.version)}`);
    assert.equal(response.status, 200, "the room's own banner page still shows it");
    assert.equal(Buffer.from(await response.arrayBuffer()).length, PNG.length);

    // The scenes made for Damian's banners are for Freeplay Kingz's players alone.
    for (const [room, own] of [[1, true], [2, false]]) {
      const seen = await (await fetch(`${base}/api/banners`, { headers: { Authorization: `Bearer ${signCustomerToken('+15550100001', room)}` } })).json();
      assert.equal(seen.ownScenes, own);
    }

    response = await fetch(`${base}/api/banners/6/image`);
    assert.equal(response.status, 200, 'a banner on show is public, like the home page');
  } finally {
    server.close();
    db.query = original;
  }
});

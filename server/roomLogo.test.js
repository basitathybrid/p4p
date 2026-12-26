const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const db = require('./db');
const { signSupervisorToken } = require('./auth');
const { withLogos } = require('./roomLogo');

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('logo')]);

test("only the room's master account changes the logo, and only for its own room", async () => {
  const original = { query: db.query, getConnection: db.getConnection };
  const logos = new Map([[1, { image_type: 'image/png', image_data: Buffer.from('room one'), version: 'one' }]]);
  const audit = [];
  let broken = false;
  db.query = async (sql, params = []) => {
    if (sql.includes('game_room_logos')) {
      if (broken) throw new Error('logos unavailable');
      if (sql.includes('INSERT')) { logos.set(params[0], { image_type: params[1], image_data: params[2], version: params[3] }); return [{ affectedRows: 1 }]; }
      if (sql.includes('DELETE')) return [{ affectedRows: logos.delete(params[0]) ? 1 : 0 }];
      if (sql.includes('IN (?)')) return [params[0].filter((id) => logos.has(id)).map((id) => ({ game_room_id: id, version: logos.get(id).version }))];
      return [logos.has(params[0]) ? [logos.get(params[0])] : []];
    }
    if (sql.includes('audit')) { audit.push(params); return [{}]; }
    if (sql.includes('is_active = 1')) return [[{ id: params[0], is_master: Number(params[0]) === 3 ? 1 : 0, full_name: 'Boss', username: 'boss', game_room_id: 2 }]];
    return [[]];
  };
  const { app } = require('./index');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/room-logo`;
  const as = (id, extra = {}) => ({ Authorization: `Bearer ${signSupervisorToken({ id, name: 'Boss', username: 'boss', gameRoomId: 2 })}`, ...extra });
  const put = (id, body, type = 'image/png') => fetch(`${base}/manage`, { method: 'PUT', headers: as(id, { 'Content-Type': type }), body });
  try {
    assert.equal((await fetch(`${base}/manage`)).status, 401);
    assert.equal((await put(4, PNG)).status, 403, 'another supervisor cannot');
    assert.equal((await fetch(`${base}/manage`, { method: 'DELETE', headers: as(4) })).status, 403);
    assert.equal((await put(3, '<svg/>', 'image/svg+xml')).status, 400, 'no SVG: it could carry a script');
    assert.equal((await put(3, 'not a picture')).status, 400);
    assert.equal((await fetch(`${base}/2/image`)).status, 404, 'no logo yet');

    const saved = await (await put(3, PNG)).json();
    assert.equal(saved.gameRoomId, 2);
    assert.match(saved.logo, /^[0-9a-f]{16}$/);
    assert.equal((await (await fetch(`${base}/manage`, { headers: as(3) })).json()).logo, saved.logo);
    const image = await fetch(`${base}/2/image?v=${saved.logo}`);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.match(image.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);
    assert.equal((await fetch(`${base}/2/image?v=old`)).headers.get('cache-control'), 'no-cache');
    assert.notEqual((await (await put(3, PNG)).json()).logo, saved.logo, 'a new logo gets a new address');
    assert.equal(logos.get(1).version, 'one', 'room 1 stays as it was');

    const rooms = await withLogos([{ gameRoomId: 1, name: 'One' }, { gameRoomId: 9, name: 'Nine' }]);
    assert.deepEqual(rooms, [{ gameRoomId: 1, name: 'One', logo: 'one' }, { gameRoomId: 9, name: 'Nine', logo: null }]);
    assert.deepEqual(await withLogos([]), []);

    assert.equal((await (await fetch(`${base}/manage`, { method: 'DELETE', headers: as(3) })).json()).logo, null);
    assert.equal(logos.has(2), false);
    assert.equal(logos.has(1), true);
    assert.equal(audit.length, 3, 'two changes and one removal are in the audit log');

    broken = true;
    assert.deepEqual(await withLogos([{ gameRoomId: 1 }]), [{ gameRoomId: 1, logo: null }], 'players still get their rooms');
  } finally {
    server.close();
    Object.assign(db, original);
  }
});

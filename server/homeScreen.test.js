const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'home-screen-test-secret';

const db = require('./db');
require('./gameRooms').isActiveMember = async () => true;
const { app } = require('./index');
const { homeScreenDevices } = require('./homeScreen');
const { signCustomerToken } = require('./auth');

test('a player\'s own device is remembered, once, and nothing else is accepted', async () => {
  const originalQuery = db.query;
  const saved = new Set();
  db.query = async (sql, params) => {
    if (sql.startsWith('INSERT INTO customer_home_screen')) { saved.add(params.join(' ')); return [{ affectedRows: 1 }]; }
    if (sql.startsWith('SELECT device, TIMESTAMPDIFF')) return [[...saved].filter((row) => row.startsWith(params[0])).map((row) => ({ device: row.split(' ')[1], ago: 5 }))];
    throw new Error(`Unexpected query: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const send = async (body, token) => (await fetch(`http://127.0.0.1:${server.address().port}/api/customer/home-screen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  })).status;
  try {
    const player = signCustomerToken('12025550111', 1);
    assert.equal(await send({ device: 'iphone' }), 401);
    assert.equal(await send({ device: 'toaster' }, player), 400);
    assert.equal(await send({}, player), 400);
    assert.equal(await send({ device: 'iphone', phone: '12025550222' }, player), 200); // only ever the signed-in player
    assert.equal(await send({ device: 'iphone' }, player), 200);
    assert.deepEqual(await homeScreenDevices('12025550111'), { devices: ['iphone'], opened: { iphone: 5 } });
    assert.deepEqual(await homeScreenDevices('12025550222'), { devices: [], opened: {} });
  } finally {
    db.query = originalQuery;
    server.close();
  }
});

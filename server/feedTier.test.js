const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'feed-tier-test-secret';
const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true;
require('./gameRooms').isActiveMember = async () => true;
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
const { signCustomerToken, signSupervisorToken } = require('./auth');

// Two players in the feed: one shows their tier, one does not.
function fakeDatabase() {
  const state = { show: { 'p-gold': 1, 'p-hidden': 0 }, tiersFail: false };
  const tiers = { 'p-gold': 'Gold', 'p-hidden': 'Diamond' };
  const post = (id, role, author, name) => ({ id, author_role: role, author_id: author, author_name: name, body: 'Hi', status: 'approved', decline_reason: null, seconds_ago: 5 });
  db.query = async (sql, params = []) => {
    if (sql.includes('a.show_tier')) {
      if (state.tiersFail) throw new Error('no tiers');
      assert.equal(params[1], 1, 'tiers are read for the room of the feed');
      return [params[0].filter((phone) => tiers[phone]).map((phone) => ({ phone, show_tier: state.show[phone], tier: tiers[phone] }))];
    }
    if (sql.startsWith('UPDATE applications SET show_tier')) { state.show[params[1]] = params[0]; return [{ affectedRows: 1 }]; }
    if (sql.includes('FROM applications')) return [[{ name: 'Sara Khan', status: 'approved' }]];
    if (sql.includes('FROM supervisors WHERE id = ?')) return [[{ id: 7, full_name: 'Damian', username: 'damian' }]];
    if (sql.includes('newCount') || sql.includes('LEFT JOIN feed_seen')) return [[{ total: 0 }]];
    if (sql.includes('feed_comment_rewards')) return [[]];
    if (sql.includes('ROW_NUMBER()')) return [[{ id: 9, post_id: 1, author_role: 'customer', author_id: 'p-hidden', author_name: 'Max B.', body: 'Yo', seconds_ago: 1 }]];
    if (sql.includes('FROM feed_posts p')) return [[post(1, 'customer', 'p-gold', 'Sara K.'), post(2, 'customer', 'p-hidden', 'Max B.'), post(3, 'supervisor', '7', 'Damian')]];
    return [[]];
  };
  return state;
}

test('the feed shows a player’s tier only while they want it shown', async (t) => {
  const { query } = db;
  const state = fakeDatabase();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => { db.query = query; server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/feed`;
  const call = async (token, path, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const player = signCustomerToken('p-hidden', 1);
  const staff = signSupervisorToken({ id: 7, username: 'damian', gameRoomId: 1 });
  const shown = async (token) => (await call(token, '/posts')).data.posts.map((post) => post.author.tier);

  assert.deepEqual(await shown(player), ['Gold', null, null], 'supervisors have no tier');
  assert.deepEqual(await shown(staff), ['Gold', null, null], 'hidden from staff in the feed too');
  assert.equal((await call(player, '/posts')).data.posts[0].latestComments[0].author.tier, null);

  assert.deepEqual((await call(player, '/my-tier')).data, { success: true, tier: 'Diamond', showTier: false });
  assert.deepEqual((await call(player, '/my-tier', 'PUT', { showTier: true })).data, { success: true, tier: 'Diamond', showTier: true });
  assert.deepEqual(await shown(player), ['Gold', 'Diamond', null]);
  assert.equal(state.show['p-gold'], 1, 'another player’s choice is not touched');
  assert.equal((await call(player, '/my-tier', 'PUT', { showTier: 'yes' })).status, 400);
  assert.equal((await call(staff, '/my-tier', 'PUT', { showTier: true })).status, 403);

  // The feed still opens when the tiers cannot be read.
  const log = console.error; console.error = () => {}; state.tiersFail = true;
  assert.deepEqual(await shown(player), [null, null, null]);
  console.error = log;
});

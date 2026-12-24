const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'community-feed-test-secret';
const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
const { app } = require('./index');
const { signCustomerToken, signBasicUserToken, signAnonymousSupportToken } = require('./auth');
const { shortName, initials } = require('./communityFeed');

test('members are shown by first name and last initial only', () => {
  assert.equal(shortName('Sara Khan'), 'Sara K.');
  assert.equal(shortName('  Jason   de la Cruz '), 'Jason C.');
  assert.equal(shortName('Priya'), 'Priya');
  assert.equal(shortName(''), 'Member');
  assert.equal(initials('Sara K.'), 'SK');
  assert.equal(initials('Damian'), 'D');
  assert.equal(initials('ZZ Test Player'), 'ZP');
  assert.equal(initials(''), '?');
  // The feed only knows the short name; its avatar must match the one made from the full name.
  for (const name of ['Sara Khan', 'ZZ Test Customer', '  Jason   de la Cruz ', 'Priya', 'Test Player 65', 'Ana (VIP)']) {
    assert.equal(initials(shortName(name)), initials(name), name);
  }
});

test('only approved members and active supervisors can open the feed', async () => {
  const query = db.query;
  db.query = async (sql, params) => {
    if (sql.includes('FROM applications WHERE phone')) return [[params[0] === 'approved-phone' ? { name: 'Sara Khan', status: 'approved' } : { name: 'New Person', status: 'pending_review' }]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/feed`;
  const status = async (token) => (await fetch(`${base}/manage/summary`, token ? { headers: { Authorization: `Bearer ${token}` } } : {})).status;
  try {
    assert.equal(await status(null), 401);
    assert.equal(await status(signCustomerToken('pending-phone')), 403, 'members waiting for approval cannot use the feed');
    assert.equal(await status(signBasicUserToken({ id: 9 })), 403);
    assert.equal(await status(signAnonymousSupportToken('00000000-0000-4000-8000-000000000009')), 403);
    assert.equal(await status(signCustomerToken('approved-phone')), 403, 'approved members cannot open the supervisor approvals');
  } finally {
    db.query = query;
    await new Promise((resolve) => server.close(resolve));
  }
});

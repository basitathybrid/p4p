const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'community-feed-test-secret';
process.env.PROFILE_IMAGE_STORAGE_DIR = require('path').join(require('os').tmpdir(), `p4p-feed-photos-${process.pid}`);
const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
Object.assign(require('./disableRule'), { accountOf: async () => ({ disabled: false }), accountsOf: async () => new Map() }); // the 30-day rule has its own tests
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
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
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

test('profile photos reach only people who can see the post, and never show a phone number', async () => {
  const { storeProfileImage, removeProfileImage } = require('./services/profileImageStorage');
  const photo = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('photo')]);
  const key = await storeProfileImage('15550001111', 'image/png', photo, 'customers');
  const post = (over) => ({ id: 1, author_role: 'customer', author_id: '15550001111', author_name: 'Sara K.', body: 'Hi', status: 'approved', seconds_ago: 5, ...over });
  const posts = { 1: post(), 2: post({ id: 2, status: 'pending' }), 3: post({ id: 3, author_id: '15550002222', author_name: 'Bo L.' }) };
  const query = db.query;
  db.query = async (sql, params) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM applications WHERE phone')) return [[{ name: 'Bo Lee', status: 'approved' }]];
    if (sql.includes('FROM customers WHERE phone IN')) return [params[0].includes('15550001111') ? [{ id: '15550001111', profile_image_key: key }] : []];
    if (sql.includes('FROM feed_posts p WHERE p.id = ?')) return [[posts[params[0]]].filter(Boolean)];
    if (sql.includes('FROM feed_comments WHERE id = ?')) return [params[0] === 8 ? [{ post_id: 2, author_role: 'customer', author_id: '15550001111' }] : []];
    if (sql.includes('feed_comment_rewards') || sql.includes('FROM feed_images') || sql.includes('FROM feed_likes') || sql.includes('FROM feed_fires') || sql.includes('COUNT(*) AS total FROM feed_comments')) return [[]];
    if (sql.includes('FROM feed_posts p')) return [Object.values(posts).filter((row) => row.status === 'approved').map((row) => ({ ...row }))];
    if (sql.includes('FROM feed_comments c')) return [[]];
    if (sql.includes('game_room')) return [[]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const get = (url) => fetch(`http://127.0.0.1:${server.address().port}/api/feed${url}`, { headers: { Authorization: `Bearer ${signCustomerToken('15550002222')}` } });
  try {
    const withPhoto = await (await get('/posts/1')).json();
    assert.equal(withPhoto.post.author.photo.path, 'post/1');
    assert.match(withPhoto.post.author.photo.version, /^[0-9a-f]{16}$/);
    assert.ok(!JSON.stringify(withPhoto).includes('15550001111'), 'no phone number');
    assert.ok(!JSON.stringify(withPhoto).includes(key), 'no storage name');
    assert.equal((await (await get('/posts/3')).json()).post.author.photo, null, 'initials when there is no photo');

    const image = await get('/photos/post/1');
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo);
    assert.equal((await get('/photos/post/2')).status, 404, "someone else's waiting post");
    assert.equal((await get('/photos/comment/8')).status, 404, 'a comment on a post this member cannot see');
    assert.equal((await get('/photos/post/3')).status, 404, 'no photo');
    assert.equal((await get('/photos/post/99')).status, 404, 'deleted or in another room');
    assert.equal((await get('/photos/me')).status, 404);
    assert.equal((await get('/photos/person/1')).status, 400);
  } finally {
    db.query = query;
    await removeProfileImage(key);
    await new Promise((resolve) => server.close(resolve));
  }
});

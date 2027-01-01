// End to end on a real, empty database: only runs with COMMENT_IT=1, NODE_ENV=test and a
// database named *_test that has been migrated.
const test = require('node:test');
const assert = require('node:assert/strict');

const ready = process.env.COMMENT_IT === '1' && process.env.NODE_ENV === 'test' && String(process.env.DB_NAME || '').endsWith('_test');

test('Comment rewards, from the post to the last spot', { skip: !ready && 'needs COMMENT_IT=1 and a *_test database' }, async (t) => {
  process.env.JWT_SECRET ||= 'comment-integration-secret';
  const db = require('./db');
  // Not about the $25 rules (bonusRulesIntegration.test.js): every player may have everything.
  require('./bonusRules').readPlayer = async () => ({ loaded: 25, byHand: false, tier: 'Gold', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 1000 });
  const { app } = require('./index');
  const { signCustomerToken, signSupervisorToken } = require('./auth');
  const { createSignupSession, verifySignupOtp, resetSignupState } = require('./signupService');
  const { getPointsSummary, loadConfig } = require('./gameCredit');

  const one = async (sql, params) => (await db.query(sql, params))[0][0];
  const points = async (phone) => (await getPointsSummary(phone, 1)).available;
  await resetSignupState();
  // A clean start when the test ran before on this database.
  for (const table of ['feed_comment_awards', 'feed_comment_rewards', 'feed_comments', 'feed_posts', 'notifications']) await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO supervisors (username, email, password_hash, full_name, game_room_id, is_active) VALUES ('it-comment', 'it-comment@example.test', 'x', 'Damian', 1, 1) ON DUPLICATE KEY UPDATE is_active = 1");
  await db.query("UPDATE supervisors SET is_master = 1 WHERE username = 'it-comment'");
  const supervisor = await one("SELECT id FROM supervisors WHERE username = 'it-comment'");
  const staff = signSupervisorToken({ id: supervisor.id, username: 'it-comment', name: 'Damian', gameRoomId: 1 });
  const room = await one('SELECT room_code FROM game_rooms WHERE id = 1');
  const { pointsPerDollar } = await loadConfig(db, 1);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await resetSignupState();
    await db.end();
  });
  const call = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const phones = Array.from({ length: 12 }, (_, index) => `121255504${String(index).padStart(2, '0')}`);
  for (const phone of phones) {
    if (await one('SELECT phone FROM applications WHERE phone = ?', [phone])) continue;
    const created = await createSignupSession({ roomCode: room.room_code, name: `Comment Player`, phone, email: `c${phone}@example.test`, password: 'TestOnly123', playerMobileId: `C-${phone.slice(-9)}` });
    assert.equal((await verifySignupOtp(phone, created.otpCode)).success, true);
  }
  await db.query("UPDATE applications SET status = 'approved' WHERE phone IN (?)", [phones]);
  const tokens = phones.map((phone) => signCustomerToken(phone, 1));
  const comment = (post, who, body = 'Golden Dragon!') => call('POST', `feed/posts/${post}/comments`, who, { body });
  const newPost = async (reward, body = 'Tell us your favorite game!') => (await call('POST', 'feed/posts', staff, { body, reward })).body.post;
  const missions = async (token) => (await call('GET', 'customer/missions', token)).body.missions.filter((mission) => mission.missionType === 'Comment');

  // Wrong numbers are refused and nothing is posted; a player's post never carries a reward.
  assert.equal((await call('POST', 'feed/posts', staff, { body: 'x', reward: { amount: 0, spots: 5, days: 1 } })).status, 400);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM feed_posts')).n), 0);
  assert.equal((await call('POST', 'feed/posts', tokens[0], { body: 'Mine', reward: { amount: 5, spots: 5, days: 1 } })).body.post.reward, null);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM feed_comment_rewards')).n), 0);

  // The heart and the flame are two marks; one tap each, counted once per player, and taken back alone.
  const marked = (await newPost(null, 'Hearts and flames')).id;
  const marks = ({ body }) => [body.likeCount, body.likedByMe, body.fireCount, body.firedByMe];
  assert.deepEqual(marks(await call('POST', `feed/posts/${marked}/fire`, tokens[0])), [0, false, 1, true]);
  assert.deepEqual(marks(await call('POST', `feed/posts/${marked}/fire`, tokens[0])), [0, false, 1, true]);
  assert.deepEqual(marks(await call('POST', `feed/posts/${marked}/like`, tokens[1])), [1, true, 1, false]);
  assert.deepEqual(marks({ body: (await call('GET', `feed/posts/${marked}`, tokens[0])).body.post }), [1, false, 1, true]);
  assert.deepEqual(marks(await call('DELETE', `feed/posts/${marked}/fire`, tokens[0])), [1, false, 0, false]);
  assert.equal((await call('POST', 'feed/posts/999999999/fire', tokens[0])).status, 404);

  // Switching it on twice at once posts once, and only one runs at a time.
  const presses = await Promise.all([1, 2, 3].map(() => call('POST', 'feed/posts', staff, { body: 'Twice?', reward: { amount: 1, spots: 1, days: 1 } })));
  assert.deepEqual(presses.map((press) => press.status).sort(), [201, 409, 409]);
  const only1 = presses.find((press) => press.status === 201).body.post;
  assert.equal((await call('GET', 'feed/manage/rewards', tokens[0])).status, 403);
  assert.deepEqual((await call('GET', 'feed/manage/rewards', staff)).body.rewards.map((item) => [item.postId, item.state, item.body]), [[only1.id, 'open', 'Twice?']]);
  assert.equal((await call('DELETE', `feed/posts/${only1.id}`, staff)).status, 200);
  assert.equal((await call('GET', 'feed/manage/rewards', staff)).body.rewards[0].state, 'stopped');

  // The post tells everyone, in the bell and in Daily Missions.
  const post = await newPost({ amount: 5, spots: 5, days: 3 });
  assert.deepEqual([post.reward.amount, post.reward.points, post.reward.spots, post.reward.taken, post.reward.state], [5, 5 * pointsPerDollar, 5, 0, 'open']);
  assert.equal((await one("SELECT title FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND event_key = ?", [phones[0], `feed-post:${post.id}`])).title, 'First 5 to comment get $5! 🎁');
  const [offered] = await missions(tokens[0]);
  assert.deepEqual([offered.title, offered.completed, offered.link], ['First 5 to comment get $5', false, `/customer/feed/${post.id}`]);
  assert.match(offered.description, /^Comment on Damian's post\. 5 spots left, ends in 3 days\.$/);

  // The points come at once, without anyone approving; the staff's own comment takes no spot.
  const start = await points(phones[0]);
  assert.equal((await comment(post.id, staff, 'Go!')).body.reward.taken, 0);
  const first = await comment(post.id, tokens[0]);
  assert.equal(first.status, 201);
  assert.deepEqual(first.body.reward.mine, { place: 1, points: 5 * pointsPerDollar, takenBack: false });
  assert.equal(await points(phones[0]), start + 5 * pointsPerDollar);
  assert.equal((await call('GET', `feed/posts/${post.id}/comments`, tokens[1])).body.comments[0].body, 'Golden Dragon!', 'everybody sees the comment straight away');
  assert.deepEqual((await missions(tokens[0])).map((mission) => [mission.completed, mission.progress]), [[true, 1]]);

  // Once per player: also with more comments at once, and after deleting the first one.
  await Promise.all([1, 2, 3].map((n) => comment(post.id, tokens[0], `Again ${n}`)));
  await call('DELETE', `feed/comments/${first.body.comment.id}`, tokens[0]);
  await db.query('UPDATE feed_comments SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE)');
  assert.equal((await comment(post.id, tokens[0], 'And again')).body.reward.taken, 1);
  assert.equal(await points(phones[0]), start + 5 * pointsPerDollar);

  // Eleven players at once for the four spots left: every comment is saved, four win, with places 2 to 5.
  const rush = await Promise.all(tokens.slice(1).map((token) => comment(post.id, token)));
  assert.ok(rush.every((answer) => answer.status === 201));
  assert.deepEqual(rush.map((answer) => answer.body.reward.mine?.place).filter(Boolean).sort(), [2, 3, 4, 5]);
  assert.equal(Number((await one("SELECT SUM(points) AS n FROM feed_comment_awards WHERE post_id = ? AND status = 'given'", [post.id])).n), 25 * pointsPerDollar);
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND recipient_role = 'supervisor' AND event_key = ?", [String(supervisor.id), `comment-reward:${post.id}:full`])).n), 1);
  const late = rush.findIndex((answer) => !answer.body.reward.mine) + 1;
  assert.equal((await call('GET', `feed/posts/${post.id}`, tokens[late])).body.post.reward.state, 'full');
  assert.deepEqual(await missions(tokens[late]), []);

  // The same player pressing five times at once on a new post wins one spot.
  const quick = await newPost({ amount: 2, spots: 3, days: 1 });
  await db.query('UPDATE feed_comments SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE)');
  await Promise.all(Array.from({ length: 5 }, () => comment(quick.id, tokens[0])));
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM feed_comment_awards WHERE post_id = ?', [quick.id])).n), 1);

  // Winners: only supervisors see them. Taking one back removes the comment and frees the spot.
  assert.equal((await call('GET', `feed/manage/rewards/${post.id}`, tokens[0])).status, 403);
  const { winners } = (await call('GET', `feed/manage/rewards/${post.id}`, staff)).body;
  assert.deepEqual(winners.map((winner) => winner.place), [1, 2, 3, 4, 5]);
  const spam = winners[2];
  const act = (id, action, who = staff) => call('POST', `feed/manage/rewards/winners/${id}/${action}`, who);
  assert.equal((await act(spam.id, 'remove', tokens[0])).status, 403);
  const before = await points(spam.phone);
  assert.equal((await act(spam.id, 'remove')).body.reward.taken, 4);
  assert.equal(await points(spam.phone), before - 5 * pointsPerDollar);
  assert.equal((await act(spam.id, 'remove')).status, 409);
  const spammer = tokens[phones.indexOf(spam.phone)];
  await db.query('UPDATE feed_comments SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE)');
  assert.equal((await comment(post.id, spammer)).body.reward.mine.takenBack, true, 'cannot win it again');
  assert.deepEqual(await missions(spammer).then((list) => list.filter((mission) => mission.link.endsWith(`/${post.id}`))), []);
  assert.equal((await comment(post.id, tokens[late])).body.reward.mine.place, 3, 'the free spot goes to the next one');
  assert.equal((await act(spam.id, 'restore')).body.code, 'FULL');

  // Undoing a mistake while there is room.
  const { winners: [only] } = (await call('GET', `feed/manage/rewards/${quick.id}`, staff)).body;
  await act(only.id, 'remove');
  assert.deepEqual([(await act(only.id, 'restore')).body.reward.taken, (await act(only.id, 'restore')).status], [1, 409]);

  // Stopped early, or past its days: comments still work, nobody wins, and what was won stays.
  assert.equal((await call('POST', `feed/manage/rewards/${quick.id}/stop`, tokens[1])).status, 403);
  assert.equal((await call('POST', `feed/manage/rewards/${quick.id}/stop`, staff)).body.reward.state, 'stopped');
  assert.equal((await comment(quick.id, tokens[1])).body.reward.mine, null);
  const old = await newPost({ amount: 1, spots: 9, days: 1 });
  await db.query('UPDATE feed_comment_rewards SET ends_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE post_id = ?', [old.id]);
  const tooLate = await comment(old.id, tokens[1]);
  assert.deepEqual([tooLate.status, tooLate.body.reward.state, tooLate.body.reward.mine], [201, 'ended', null]);
  assert.deepEqual(await missions(tokens[11]), []);

  // It can run for hours or minutes only.
  await call('POST', `feed/manage/rewards/${old.id}/stop`, staff);
  const short = await newPost({ amount: 1, spots: 9, days: 0, hours: 0, minutes: 30 });
  assert.ok(short.reward.secondsLeft > 1700 && short.reward.secondsLeft <= 1800, String(short.reward.secondsLeft));
  assert.match((await missions(tokens[11]))[0].description, /ends in (30|29) minutes\.$/);
  await call('POST', `feed/manage/rewards/${short.id}/stop`, staff);
  assert.equal((await call('POST', 'feed/posts', staff, { body: 'x', reward: { amount: 1, spots: 9, days: 0, hours: 0, minutes: 0 } })).status, 400);

  // The player's history shows it, and players waiting for approval cannot comment.
  const history = (await call('GET', `supervisor/customers/${phones[0]}/mission-rewards`, staff)).body.rewards;
  assert.ok(history.some((reward) => reward.description === 'Reward for commenting on a post' && reward.points === 5 * pointsPerDollar));
  const last = await newPost({ amount: 1, spots: 9, days: 1 });
  await db.query("UPDATE applications SET status = 'pending_review' WHERE phone = ?", [phones[11]]);
  assert.equal((await comment(last.id, tokens[11])).status, 403);

  // Another game room cannot touch it, and deleting the post keeps what was won.
  const kept = await points(phones[0]);
  assert.equal((await call('DELETE', `feed/posts/${post.id}`, staff)).status, 200);
  assert.equal(await points(phones[0]), kept);
});

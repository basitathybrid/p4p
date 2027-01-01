const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { validateFile } = require('./supportChat');
const { OWNER_IN_ROOM_SQL, requestRoomId } = require('./gameRooms');
const { isFeatureOn } = require('./roomFeatures');
const { storeFeedImage, readFeedImage, removeFeedImage } = require('./services/feedImageStorage');
const { openProfileImage } = require('./services/profileImageStorage');
const { shownTierSql } = require('./tierWelcome');
const { isMasterSupervisor } = require('./homeBanners');
const { mayManage } = require('./staffAccess');
const { REFUSED } = require('./masterOnly');
const { addReward, commentAndReward, isRunning, stopReward, manageRouter: rewardsManageRouter, offer, readReward, rewardsOf, timeLeft } = require('./commentRewards');

// Community feed: Damian and the supervisors post news and pictures for every approved member;
// members like, comment and report, and may share their own posts, which wait for any
// supervisor to approve or decline them. Pictures are uploaded one at a time first (so a post
// with many pictures does not need one huge request), then attached when the post is sent.

const router = express.Router();

const MAX_BODY = 3000;
const MAX_COMMENT = 1000;
const MAX_IMAGES = 20;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_UNCLAIMED_IMAGES = 40;
const MAX_PENDING_POSTS = 5;
const PAGE_SIZE = 10;
const COMMENT_PAGE = 30;
const COMMENTS_PER_MINUTE = 5;
const PENDING_DAYS = 7;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DECLINE_REASON_MAX = 300;

function fail(res, status, code, message) {
  return res.status(status).json({ success: false, code, message });
}

// "Sara Khan" -> "Sara K." so members never see each other's full names.
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Member';
  if (parts.length === 1) return parts[0].slice(0, 40);
  return `${parts[0].slice(0, 40)} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function initials(name) {
  // The first and the last word, as in client/src/initials.js.
  const words = String(name || '').trim().split(/\s+/);
  const first = words[0].match(/\p{L}/u)?.[0] || '';
  const last = words.length > 1 ? words[words.length - 1].match(/^\p{L}/u)?.[0] || '' : '';
  return (first + last).toUpperCase() || '?';
}

function snippet(text, length = 80) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length - 1)}…` : clean;
}

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Who is asking, checked against the database on every request: only active supervisors and
// approved members can use the feed.
// Each game room has its own feed: viewer.roomId limits everything below to that room.
async function loadViewer(req, res, next) {
  const roomId = requestRoomId(req);
  try {
    if (req.user.role === 'supervisor') {
      const [[row]] = await db.query(
        `SELECT id, full_name, username FROM supervisors WHERE id = ? AND is_active = 1 AND (game_room_id = ? OR (${OWNER_IN_ROOM_SQL}))`,
        [req.user.id, roomId, roomId],
      );
      if (!row) return fail(res, 403, 'FORBIDDEN', 'Your account cannot use the community feed.');
      const name = String(row.full_name || row.username || 'Supervisor').trim().slice(0, 120);
      req.viewer = { role: 'supervisor', id: String(row.id), key: `s:${row.id}`, name, isStaff: true, roomId };
      return next();
    }
    // A basic user the master let work here acts as the game room's staff, under their own name and mark.
    if (req.user.role === 'basic' && mayManage(req.staffAccess, req.originalUrl)) {
      const inFeed = req.staffAccess.includes('community');
      // The Promos box reaches only the comment rewards, not the feed.
      if (!inFeed && req.method === 'GET' && !req.path.startsWith('/manage/rewards')) return fail(res, 403, 'FORBIDDEN', 'Your account cannot use the community feed.');
      const name = String(req.user.name || req.user.username || 'Staff').trim().slice(0, 120);
      req.viewer = { role: 'supervisor', id: `b${req.user.id}`, key: `b:${req.user.id}`, name, isStaff: true, roomId, mayReward: req.staffAccess.includes('promos'), mayPost: inFeed };
      return next();
    }
    if (req.user.role === 'customer') {
      const [[row]] = await db.query(
        'SELECT name, status FROM applications WHERE phone = ? AND game_room_id = ? LIMIT 1',
        [req.user.phone, roomId],
      );
      if (!row || row.status !== 'approved') return fail(res, 403, 'FORBIDDEN', 'The community feed is for approved members.');
      req.viewer = { role: 'customer', id: String(req.user.phone), key: `c:${req.user.phone}`, name: shortName(row.name), isStaff: false, roomId };
      return next();
    }
    return fail(res, 403, 'FORBIDDEN', 'Your account cannot use the community feed.');
  } catch (error) {
    console.error('feed viewer check failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to open the community feed.');
  }
}

function requireStaff(req, res, next) {
  if (req.viewer.isStaff) return next();
  return fail(res, 403, 'FORBIDDEN', 'Only supervisors can do this.');
}

const isMine = (row, viewer) => row.author_role === viewer.role && String(row.author_id) === viewer.id;

// Profile photos in the feed. The app asks for a photo by post or comment, never by person: a
// member's id is their phone number and must not reach other members. The version changes when
// the photo does, so the app loads each photo once and still shows a new one.
const PHOTO_TABLES = { supervisor: ['supervisors', 'id'], customer: ['customers', 'phone'] };

async function addPhotoKeys(rows) {
  for (const [role, [table, column]] of Object.entries(PHOTO_TABLES)) {
    const ids = [...new Set(rows.filter((row) => row?.author_role === role).map((row) => String(row.author_id)))];
    if (!ids.length) continue;
    try {
      const [accounts] = await db.query(`SELECT ${column} AS id, profile_image_key FROM ${table} WHERE ${column} IN (?) AND profile_image_key IS NOT NULL`, [ids]);
      const keys = new Map(accounts.map((account) => [String(account.id), account.profile_image_key]));
      for (const row of rows) if (row?.author_role === role) row.photo_key = keys.get(String(row.author_id)) || null;
    } catch (error) {
      // The feed still works with initials.
      console.error('load feed profile photos failed:', error);
    }
  }
  return rows;
}

// The tier shown next to a player's name: their current one in this game room, the same as on
// their own pages. A player can switch it off in Settings (applications.show_tier).
async function readTiers(phones, roomId) {
  const [players] = await db.query(
    `SELECT a.phone, a.show_tier, ${shownTierSql('u')} AS tier
     FROM applications a
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.phone IN (?) AND a.game_room_id = ? AND a.status = 'approved'`,
    [phones, roomId],
  );
  return new Map(players.map((player) => [String(player.phone), { tier: player.tier, show: Number(player.show_tier) === 1 }]));
}

async function addAuthors(rows, roomId) {
  await addPhotoKeys(rows);
  const members = rows.filter((row) => row?.author_role === 'customer');
  if (!members.length) return rows;
  try {
    const tiers = await readTiers([...new Set(members.map((row) => String(row.author_id)))], roomId);
    for (const row of members) {
      const player = tiers.get(String(row.author_id));
      row.author_tier = player?.show ? player.tier : null;
    }
  } catch (error) {
    // The feed still works without tiers.
    console.error('load feed tiers failed:', error);
  }
  return rows;
}

function photoOf(row, path) {
  if (!row.photo_key) return null;
  return { path, version: crypto.createHash('sha256').update(row.photo_key).digest('hex').slice(0, 16) };
}

function mapAuthor(row, path) {
  return { name: row.author_name, initials: initials(row.author_name), isStaff: row.author_role === 'supervisor', tier: row.author_tier || null, photo: photoOf(row, path) };
}

function mapComment(row, viewer) {
  return {
    id: Number(row.id),
    postId: Number(row.post_id),
    body: row.body,
    author: mapAuthor(row, `comment/${Number(row.id)}`),
    secondsAgo: Math.max(0, Number(row.seconds_ago) || 0),
    isMine: isMine(row, viewer),
    canDelete: viewer.isStaff || isMine(row, viewer),
  };
}

const COMMENT_COLUMNS = `c.id, c.post_id, c.author_role, c.author_id, c.author_name, c.body,
  TIMESTAMPDIFF(SECOND, c.created_at, NOW()) AS seconds_ago`;

// Adds pictures, like and comment counts and (optionally) the 2 newest comments to posts.
async function hydratePosts(rows, viewer, { latestComments = false } = {}) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [images] = await db.query('SELECT id, post_id, width, height FROM feed_images WHERE post_id IN (?) ORDER BY sort_order, id', [ids]);
  const [likes] = await db.query(
    'SELECT post_id, COUNT(*) AS total, SUM(liker_key = ?) AS mine FROM feed_likes WHERE post_id IN (?) GROUP BY post_id',
    [viewer.key, ids],
  );
  const [fires] = await db.query(
    'SELECT post_id, COUNT(*) AS total, SUM(liker_key = ?) AS mine FROM feed_fires WHERE post_id IN (?) GROUP BY post_id',
    [viewer.key, ids],
  );
  const [counts] = await db.query(
    'SELECT post_id, COUNT(*) AS total FROM feed_comments WHERE post_id IN (?) AND deleted_at IS NULL GROUP BY post_id',
    [ids],
  );
  let recent = [];
  if (latestComments) {
    [recent] = await db.query(
      `SELECT * FROM (
         SELECT ${COMMENT_COLUMNS}, ROW_NUMBER() OVER (PARTITION BY c.post_id ORDER BY c.id DESC) AS position
         FROM feed_comments c WHERE c.post_id IN (?) AND c.deleted_at IS NULL
       ) ranked WHERE position <= 2 ORDER BY id`,
      [ids],
    );
  }
  await addAuthors([...rows, ...recent], viewer.roomId);
  const byPost = (list) => list.reduce((map, row) => map.set(Number(row.post_id), [...(map.get(Number(row.post_id)) || []), row]), new Map());
  const imageMap = byPost(images);
  const commentMap = byPost(recent);
  const likeMap = new Map(likes.map((row) => [Number(row.post_id), row]));
  const fireMap = new Map(fires.map((row) => [Number(row.post_id), row]));
  const rewards = await rewardsOf(ids.map(Number), viewer.isStaff ? null : viewer.id);
  const countMap = new Map(counts.map((row) => [Number(row.post_id), Number(row.total)]));

  return rows.map((row) => {
    const id = Number(row.id);
    const mine = isMine(row, viewer);
    return {
      id,
      body: row.body,
      status: row.status,
      declineReason: row.decline_reason || null,
      author: mapAuthor(row, `post/${id}`),
      secondsAgo: Math.max(0, Number(row.seconds_ago) || 0),
      images: (imageMap.get(id) || []).map((image) => ({ id: Number(image.id), width: Number(image.width), height: Number(image.height) })),
      likeCount: Number(likeMap.get(id)?.total || 0),
      likedByMe: Number(likeMap.get(id)?.mine || 0) > 0,
      fireCount: Number(fireMap.get(id)?.total || 0),
      firedByMe: Number(fireMap.get(id)?.mine || 0) > 0,
      commentCount: countMap.get(id) || 0,
      latestComments: latestComments ? (commentMap.get(id) || []).map((comment) => mapComment(comment, viewer)) : undefined,
      reward: rewards.get(id) || null,
      isMine: mine,
      canDelete: viewer.isStaff || mine,
      canEdit: viewer.isStaff && row.author_role === 'supervisor',
    };
  });
}

// The game room of a reported post or comment, for reports (alias r).
const REPORT_ROOM_JOIN = `LEFT JOIN feed_posts rp ON r.target_type = 'post' AND rp.id = r.target_id
  LEFT JOIN feed_comments rc ON r.target_type = 'comment' AND rc.id = r.target_id`;
const REPORT_ROOM_SQL = 'COALESCE(rp.game_room_id, rc.game_room_id)';

const POST_COLUMNS = `p.id, p.author_role, p.author_id, p.author_name, p.body, p.status, p.decline_reason,
  TIMESTAMPDIFF(SECOND, COALESCE(p.published_at, p.created_at), NOW()) AS seconds_ago`;

// A post of the viewer's game room; another room's post is not found.
async function findPost(id, roomId, conn = db) {
  const [[row]] = await conn.query(
    `SELECT ${POST_COLUMNS}, p.deleted_at FROM feed_posts p WHERE p.id = ? AND p.game_room_id = ?`,
    [id, roomId],
  );
  return row && !row.deleted_at ? row : null;
}

function canSeePost(row, viewer) {
  return row.status === 'approved' || viewer.isStaff || isMine(row, viewer);
}

// Deletes a post's pictures from storage. Rows go first so a storage hiccup never shows a
// broken picture; a file left behind in storage is only wasted space.
async function removePostImages(postId, conn = db) {
  const [images] = await conn.query('SELECT image_key FROM feed_images WHERE post_id = ?', [postId]);
  await conn.query('DELETE FROM feed_images WHERE post_id = ?', [postId]);
  return images.map((image) => image.image_key);
}

async function removeStoredImages(keys) {
  for (const key of keys) {
    try { await removeFeedImage(key); } catch (error) { console.error('remove feed picture failed:', error); }
  }
}

async function deletePost(postId, conn = db) {
  await stopReward(conn, postId, 'Post deleted');
  await conn.query('UPDATE feed_posts SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL', [postId]);
  await conn.query('UPDATE feed_reports SET resolved_at = CURRENT_TIMESTAMP, resolution = \'removed\' WHERE target_type = \'post\' AND target_id = ? AND resolved_at IS NULL', [postId]);
  return removePostImages(postId, conn);
}

router.use(requireAuth(), loadViewer);

// ---------- Reading ----------

router.get('/posts', async (req, res) => {
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  try {
    const [rows] = await db.query(
      `SELECT ${POST_COLUMNS} FROM feed_posts p
       WHERE p.game_room_id = ? AND p.status = 'approved' AND p.deleted_at IS NULL
       ORDER BY p.published_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      [req.viewer.roomId, PAGE_SIZE + 1, offset],
    );
    const posts = await hydratePosts(rows.slice(0, PAGE_SIZE), req.viewer, { latestComments: true });
    let newCount = 0;
    if (offset === 0) {
      const [[seen]] = await db.query(
        `SELECT COUNT(*) AS total FROM feed_posts p
         LEFT JOIN feed_seen s ON s.viewer_key = CONCAT(?, '@', p.game_room_id)
         WHERE p.game_room_id = ? AND p.status = 'approved' AND p.deleted_at IS NULL
           AND (s.last_seen_at IS NULL OR p.published_at > s.last_seen_at)
           AND NOT (p.author_role = ? AND p.author_id = ?)`,
        [req.viewer.key, req.viewer.roomId, req.viewer.role, req.viewer.id],
      );
      newCount = Number(seen.total) || 0;
    }
    return res.json({ success: true, posts, hasMore: rows.length > PAGE_SIZE, nextOffset: offset + PAGE_SIZE, newCount });
  } catch (error) {
    console.error('load feed failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load the community feed.');
  }
});

// A player's own switch, for the game room they are in: show my tier next to my name.
async function sendTierSetting(req, res) {
  const player = (await readTiers([req.viewer.id], req.viewer.roomId)).get(req.viewer.id);
  return res.json({ success: true, tier: player?.tier || 'Bronze', showTier: player?.show !== false });
}

function requirePlayer(req, res, next) {
  if (req.viewer.role === 'customer') return next();
  return fail(res, 403, 'FORBIDDEN', 'Only players have a tier to show.');
}

router.get('/my-tier', requirePlayer, async (req, res) => {
  try {
    return await sendTierSetting(req, res);
  } catch (error) {
    console.error('load tier setting failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load this setting.');
  }
});

router.put('/my-tier', requirePlayer, express.json({ limit: '1kb' }), async (req, res) => {
  if (typeof req.body?.showTier !== 'boolean') return fail(res, 400, 'VALIDATION_ERROR', 'Choose on or off.');
  try {
    await db.query('UPDATE applications SET show_tier = ? WHERE phone = ? AND game_room_id = ?', [req.body.showTier ? 1 : 0, req.viewer.id, req.viewer.roomId]);
    return await sendTierSetting(req, res);
  } catch (error) {
    console.error('save tier setting failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to save this setting.');
  }
});

// The member has looked at the feed: the NEW tag goes away.
router.post('/seen', async (req, res) => {
  try {
    await db.query(
      // "Seen" is per game room: a player in two rooms has two feeds.
      'INSERT INTO feed_seen (viewer_key, last_seen_at) VALUES (?, NOW()) ON DUPLICATE KEY UPDATE last_seen_at = NOW()',
      [`${req.viewer.key}@${req.viewer.roomId}`],
    );
    return res.json({ success: true });
  } catch (error) {
    console.error('mark feed seen failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to update the feed.');
  }
});

// The member's own posts that are waiting, or were declined in the last week.
router.get('/my-posts', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT ${POST_COLUMNS} FROM feed_posts p
       WHERE p.game_room_id = ? AND p.author_role = ? AND p.author_id = ? AND p.deleted_at IS NULL
         AND (p.status = 'pending' OR (p.status = 'declined' AND p.reviewed_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)))
       ORDER BY p.id DESC LIMIT 20`,
      [req.viewer.roomId, req.viewer.role, req.viewer.id],
    );
    const [me] = await addAuthors([{ author_role: req.viewer.role, author_id: req.viewer.id }], req.viewer.roomId);
    return res.json({
      success: true,
      posts: await hydratePosts(rows, req.viewer),
      maxPending: MAX_PENDING_POSTS,
      viewer: { name: req.viewer.name, initials: initials(req.viewer.name), isStaff: req.viewer.isStaff, tier: me.author_tier || null, photo: photoOf(me, 'me') },
    });
  } catch (error) {
    console.error('load my feed posts failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load your posts.');
  }
});

router.get('/posts/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  try {
    const row = await findPost(id, req.viewer.roomId);
    if (!row || !canSeePost(row, req.viewer)) return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    const [post] = await hydratePosts([row], req.viewer);
    return res.json({ success: true, post });
  } catch (error) {
    console.error('load feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load this post.');
  }
});

router.get('/posts/:id/comments', async (req, res) => {
  const id = positiveId(req.params.id);
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  try {
    const row = await findPost(id, req.viewer.roomId);
    if (!row || !canSeePost(row, req.viewer)) return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    const [rows] = await db.query(
      `SELECT ${COMMENT_COLUMNS} FROM feed_comments c WHERE c.post_id = ? AND c.deleted_at IS NULL
       ORDER BY c.id DESC LIMIT ? OFFSET ?`,
      [id, COMMENT_PAGE + 1, offset],
    );
    return res.json({
      success: true,
      comments: (await addAuthors(rows.slice(0, COMMENT_PAGE), req.viewer.roomId)).map((comment) => mapComment(comment, req.viewer)),
      hasMore: rows.length > COMMENT_PAGE,
      nextOffset: offset + COMMENT_PAGE,
    });
  } catch (error) {
    console.error('load feed comments failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load comments.');
  }
});

// The profile photo of whoever wrote a post or comment this viewer can see, or the viewer's own.
router.get('/photos/:kind{/:id}', async (req, res) => {
  const { kind } = req.params;
  try {
    let row = null;
    if (kind === 'me') row = { author_role: req.viewer.role, author_id: req.viewer.id };
    else {
      const id = positiveId(req.params.id);
      if (!id || !['post', 'comment'].includes(kind)) return res.status(400).end();
      let postId = id;
      if (kind === 'comment') {
        [[row]] = await db.query(
          'SELECT post_id, author_role, author_id FROM feed_comments WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL',
          [id, req.viewer.roomId],
        );
        if (!row) return res.status(404).end();
        postId = row.post_id;
      }
      const post = await findPost(postId, req.viewer.roomId);
      if (!post || !canSeePost(post, req.viewer)) return res.status(404).end();
      if (kind === 'post') row = post;
    }
    const [{ photo_key: key }] = await addPhotoKeys([row]);
    const image = key && await openProfileImage(key);
    if (!image) return res.status(404).end();
    res.set({ 'Content-Type': image.contentType, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return image.filePath ? res.sendFile(image.filePath) : res.send(Buffer.from(image.body));
  } catch (error) {
    console.error('load feed profile photo failed:', error);
    return res.status(500).end();
  }
});

// Pictures need the feed login, so the app fetches them and shows them from memory.
router.get('/images/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return res.status(400).end();
  try {
    const [[image]] = await db.query('SELECT post_id, uploader_key, image_key, image_type FROM feed_images WHERE id = ?', [id]);
    if (!image) return res.status(404).end();
    if (image.post_id === null) {
      if (image.uploader_key !== req.viewer.key) return res.status(404).end();
    } else {
      const post = await findPost(image.post_id, req.viewer.roomId);
      if (!post || !canSeePost(post, req.viewer)) return res.status(404).end();
    }
    const data = await readFeedImage(image.image_key);
    if (!data) return res.status(404).end();
    res.set({ 'Content-Type': image.image_type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.send(data);
  } catch (error) {
    console.error('load feed picture failed:', error);
    return res.status(500).end();
  }
});

// ---------- Posting ----------

// One picture, already shrunk by the app. Returns an id to attach to the post.
router.post('/images', express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }), async (req, res) => {
  const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
  if (!IMAGE_TYPES.has(type)) return fail(res, 400, 'VALIDATION_ERROR', 'Pictures must be JPG, PNG or WebP.');
  const problem = validateFile(type, req.body);
  if (problem) return fail(res, 400, 'VALIDATION_ERROR', problem);
  const width = Math.max(0, Math.min(20000, Number.parseInt(req.header('x-image-width'), 10) || 0));
  const height = Math.max(0, Math.min(20000, Number.parseInt(req.header('x-image-height'), 10) || 0));
  try {
    const [[waiting]] = await db.query('SELECT COUNT(*) AS total FROM feed_images WHERE post_id IS NULL AND uploader_key = ?', [req.viewer.key]);
    if (Number(waiting.total) >= MAX_UNCLAIMED_IMAGES) {
      return fail(res, 409, 'TOO_MANY', 'Too many pictures waiting. Send or cancel your post first.');
    }
    const key = await storeFeedImage(type, req.body);
    try {
      const [result] = await db.query(
        'INSERT INTO feed_images (uploader_key, image_key, image_type, width, height, bytes) VALUES (?, ?, ?, ?, ?, ?)',
        [req.viewer.key, key, type, width, height, req.body.length],
      );
      return res.status(201).json({ success: true, image: { id: Number(result.insertId), width, height } });
    } catch (error) {
      await removeStoredImages([key]);
      throw error;
    }
  } catch (error) {
    console.error('upload feed picture failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to upload the picture. Please try again.');
  }
});

// A picture the member removed before sending the post.
router.delete('/images/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid picture.');
  try {
    const [[image]] = await db.query('SELECT image_key FROM feed_images WHERE id = ? AND post_id IS NULL AND uploader_key = ?', [id, req.viewer.key]);
    if (image) {
      await db.query('DELETE FROM feed_images WHERE id = ?', [id]);
      await removeStoredImages([image.image_key]);
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('remove unsent feed picture failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to remove the picture.');
  }
});

router.post('/posts', express.json({ limit: '32kb' }), async (req, res) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  const imageIds = Array.isArray(req.body?.imageIds) ? [...new Set(req.body.imageIds.map(positiveId))] : [];
  if (imageIds.includes(null)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid picture.');
  if (body.length > MAX_BODY) return fail(res, 400, 'VALIDATION_ERROR', `Posts can be up to ${MAX_BODY} characters.`);
  if (!body && !imageIds.length) return fail(res, 400, 'VALIDATION_ERROR', 'Write something or add a picture.');
  if (imageIds.length > MAX_IMAGES) return fail(res, 400, 'VALIDATION_ERROR', `A post can have up to ${MAX_IMAGES} pictures.`);

  const viewer = req.viewer;
  // Only supervisors can put a reward on a post.
  const { reward, error: rewardProblem } = viewer.isStaff ? readReward(req.body?.reward) : { reward: null };
  if (rewardProblem) return fail(res, 400, 'VALIDATION_ERROR', rewardProblem);
  // A reward is a promo, so only the master account starts one.
  // The Promos box alone writes only posts that carry a reward.
  if (!reward && viewer.mayPost === false) return fail(res, 403, 'FORBIDDEN', 'Your account cannot use the community feed.');
  if (reward && !(viewer.mayReward ?? await isMasterSupervisor(viewer.id, viewer.roomId).catch(() => false))) return res.status(403).json(REFUSED);
  const conn = await db.getConnection();
  try {
    if (reward && !(await isFeatureOn(viewer.roomId, 'promos'))) return fail(res, 403, 'FEATURE_OFF', 'Promos is not available here.');
    await conn.beginTransaction();
    if (reward && await isRunning(conn, viewer.roomId)) {
      await conn.rollback();
      return fail(res, 409, 'REWARD_RUNNING', 'A comment reward is already on. Switch it off first.');
    }
    if (!viewer.isStaff) {
      const [[pending]] = await conn.query(
        "SELECT COUNT(*) AS total FROM feed_posts WHERE author_role = 'customer' AND author_id = ? AND game_room_id = ? AND status = 'pending' AND deleted_at IS NULL FOR UPDATE",
        [viewer.id, viewer.roomId],
      );
      if (Number(pending.total) >= MAX_PENDING_POSTS) {
        await conn.rollback();
        return fail(res, 409, 'TOO_MANY_PENDING', `You have ${MAX_PENDING_POSTS} posts waiting for approval. Please wait until a supervisor checks them.`);
      }
    }
    if (imageIds.length) {
      const [owned] = await conn.query(
        'SELECT id FROM feed_images WHERE id IN (?) AND post_id IS NULL AND uploader_key = ? FOR UPDATE',
        [imageIds, viewer.key],
      );
      if (owned.length !== imageIds.length) {
        await conn.rollback();
        return fail(res, 400, 'VALIDATION_ERROR', 'Some pictures are no longer available. Please add them again.');
      }
    }
    const status = viewer.isStaff ? 'approved' : 'pending';
    const [result] = await conn.query(
      `INSERT INTO feed_posts (author_role, author_id, author_name, body, status, published_at, game_room_id)
       VALUES (?, ?, ?, ?, ?, ${viewer.isStaff ? 'NOW()' : 'NULL'}, ?)`,
      [viewer.role, viewer.id, viewer.name, body, status, viewer.roomId],
    );
    const postId = Number(result.insertId);
    for (const [index, imageId] of imageIds.entries()) {
      await conn.query('UPDATE feed_images SET post_id = ?, sort_order = ? WHERE id = ?', [postId, index, imageId]);
    }

    if (reward) await addReward(conn, viewer.roomId, postId, reward, viewer.name);

    if (viewer.isStaff) {
      // Every approved member gets a bell notification for a supervisor post.
      await conn.query(
        `INSERT IGNORE INTO notifications
           (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
         SELECT 'customer', phone, ?, ?, 'info', ?, ?, ?, game_room_id
         FROM applications WHERE status = 'approved' AND game_room_id = ?`,
        [
          reward ? `${offer(reward)}! 🎁${reward.minutes < 1440 ? ` Only ${timeLeft(reward.minutes * 60)}` : ''}` : `New post from ${viewer.name}`,
          (reward && body ? `${viewer.name}: ${snippet(body, 120)}` : snippet(body, 140)) || `${viewer.name} shared ${imageIds.length === 1 ? 'a picture' : `${imageIds.length} pictures`}.`,
          `feed-post:${postId}`,
          `/customer/feed/${postId}`,
          JSON.stringify({ kind: 'feed_post', postId, actionLabel: 'See the post' }),
          viewer.roomId,
        ],
      );
      await writeAuditLog(req.user, 'feed_post_created', 'feed_post', postId, { pictures: imageIds.length, text: snippet(body), ...(reward ? { reward: `${offer(reward)}, ${timeLeft(reward.minutes * 60)}` } : {}) }, conn);
    } else {
      await notifySupervisors({
        connection: conn,
        gameRoomId: viewer.roomId,
        title: 'Community post waiting for approval',
        message: `${viewer.name} shared a post${imageIds.length ? ` with ${imageIds.length} picture${imageIds.length === 1 ? '' : 's'}` : ''} for approval.`,
        eventKey: `feed-pending:${postId}`,
        actionUrl: '/supervisor/community?tab=approvals',
        metadata: { kind: 'feed_pending', postId, actionLabel: 'Review post' },
      });
    }
    await conn.commit();
    const [post] = await hydratePosts([await findPost(postId, viewer.roomId)], viewer);
    return res.status(201).json({ success: true, post });
  } catch (error) {
    await conn.rollback();
    console.error('create feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to send your post. Please try again.');
  } finally {
    conn.release();
  }
});

// Supervisors can fix the text of supervisor posts.
router.patch('/posts/:id', requireStaff, express.json({ limit: '32kb' }), async (req, res) => {
  const id = positiveId(req.params.id);
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  if (!body || body.length > MAX_BODY) return fail(res, 400, 'VALIDATION_ERROR', `Posts must have 1 to ${MAX_BODY} characters.`);
  try {
    const row = await findPost(id, req.viewer.roomId);
    if (!row || row.author_role !== 'supervisor') return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    await db.query('UPDATE feed_posts SET body = ? WHERE id = ? AND game_room_id = ?', [body, id, req.viewer.roomId]);
    await writeAuditLog(req.user, 'feed_post_edited', 'feed_post', id, { before: snippet(row.body), after: snippet(body) });
    const [post] = await hydratePosts([await findPost(id, req.viewer.roomId)], req.viewer, { latestComments: true });
    return res.json({ success: true, post });
  } catch (error) {
    console.error('edit feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to save the post.');
  }
});

router.delete('/posts/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const row = await findPost(id, req.viewer.roomId, conn);
    if (!row || !(req.viewer.isStaff || isMine(row, req.viewer))) {
      await conn.rollback();
      return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    }
    const keys = await deletePost(id, conn);
    if (req.viewer.isStaff) {
      await writeAuditLog(req.user, 'feed_post_deleted', 'feed_post', id, { author: row.author_name, text: snippet(row.body), status: row.status }, conn);
    }
    await conn.commit();
    await removeStoredImages(keys);
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback();
    console.error('delete feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to delete the post.');
  } finally {
    conn.release();
  }
});

// ---------- Likes and comments ----------

// A like and a fire (the flame on Damian's Home card) are two marks of their own; a player can give both.
const MARKS = { like: 'feed_likes', fire: 'feed_fires' };

async function markState(postId, viewer) {
  const count = async (table) => {
    const [[row]] = await db.query(`SELECT COUNT(*) AS total, SUM(liker_key = ?) AS mine FROM ${table} WHERE post_id = ?`, [viewer.key, postId]);
    return [Number(row.total) || 0, Number(row.mine || 0) > 0];
  };
  const [[likeCount, likedByMe], [fireCount, firedByMe]] = await Promise.all([count(MARKS.like), count(MARKS.fire)]);
  return { likeCount, likedByMe, fireCount, firedByMe };
}

async function setMark(req, res, mark, on) {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  try {
    const row = await findPost(id, req.viewer.roomId);
    if (!row || row.status !== 'approved') return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    if (on) await db.query(`INSERT IGNORE INTO ${MARKS[mark]} (post_id, liker_key) VALUES (?, ?)`, [id, req.viewer.key]);
    else await db.query(`DELETE FROM ${MARKS[mark]} WHERE post_id = ? AND liker_key = ?`, [id, req.viewer.key]);
    return res.json({ success: true, ...(await markState(id, req.viewer)) });
  } catch (error) {
    console.error('like feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to update your like.');
  }
}

for (const mark of Object.keys(MARKS)) {
  router.post(`/posts/:id/${mark}`, (req, res) => setMark(req, res, mark, true));
  router.delete(`/posts/:id/${mark}`, (req, res) => setMark(req, res, mark, false));
}

router.post('/posts/:id/comments', express.json({ limit: '8kb' }), async (req, res) => {
  const id = positiveId(req.params.id);
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  if (!body || body.length > MAX_COMMENT) return fail(res, 400, 'VALIDATION_ERROR', `Comments must have 1 to ${MAX_COMMENT} characters.`);
  try {
    const row = await findPost(id, req.viewer.roomId);
    if (!row || row.status !== 'approved') return fail(res, 404, 'NOT_FOUND', 'This post is no longer available.');
    if (!req.viewer.isStaff) {
      const [[recent]] = await db.query(
        "SELECT COUNT(*) AS total FROM feed_comments WHERE author_role = 'customer' AND author_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 1 MINUTE)",
        [req.viewer.id],
      );
      if (Number(recent.total) >= COMMENTS_PER_MINUTE) {
        return fail(res, 429, 'SLOW_DOWN', 'You are commenting very fast. Please wait a minute.');
      }
    }
    const commentId = await commentAndReward({
      gameRoomId: req.viewer.roomId, postId: id, phone: req.viewer.isStaff ? null : req.viewer.id,
      insertComment: async (conn) => (await conn.query(
        'INSERT INTO feed_comments (post_id, author_role, author_id, author_name, body, game_room_id) VALUES (?, ?, ?, ?, ?, ?)',
        [id, req.viewer.role, req.viewer.id, req.viewer.name, body, req.viewer.roomId],
      ))[0].insertId,
    });
    const [[comment]] = await db.query(`SELECT ${COMMENT_COLUMNS} FROM feed_comments c WHERE c.id = ?`, [commentId]);
    await addAuthors([comment], req.viewer.roomId);
    const reward = (await rewardsOf([id], req.viewer.isStaff ? null : req.viewer.id)).get(id) || null;
    return res.status(201).json({ success: true, comment: mapComment(comment, req.viewer), reward });
  } catch (error) {
    console.error('add feed comment failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to add your comment.');
  }
});

async function deleteComment(id, conn = db) {
  await conn.query('UPDATE feed_comments SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL', [id]);
  await conn.query("UPDATE feed_reports SET resolved_at = CURRENT_TIMESTAMP, resolution = 'removed' WHERE target_type = 'comment' AND target_id = ? AND resolved_at IS NULL", [id]);
}

router.delete('/comments/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid comment.');
  try {
    const [[row]] = await db.query(
      'SELECT id, post_id, author_role, author_id, author_name, body FROM feed_comments WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL',
      [id, req.viewer.roomId],
    );
    if (!row || !(req.viewer.isStaff || isMine(row, req.viewer))) return fail(res, 404, 'NOT_FOUND', 'This comment is no longer available.');
    await deleteComment(id);
    if (req.viewer.isStaff && !isMine(row, req.viewer)) {
      await writeAuditLog(req.user, 'feed_comment_removed', 'feed_comment', id, { postId: Number(row.post_id), author: row.author_name, text: snippet(row.body) });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('delete feed comment failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to delete the comment.');
  }
});

// ---------- Reports ----------

router.post('/reports', express.json({ limit: '1kb' }), async (req, res) => {
  const targetType = req.body?.targetType;
  const targetId = positiveId(req.body?.targetId);
  if (!['post', 'comment'].includes(targetType) || !targetId) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid report.');
  if (req.viewer.isStaff) return fail(res, 400, 'VALIDATION_ERROR', 'Supervisors can remove posts and comments directly.');
  try {
    let target;
    if (targetType === 'post') {
      target = await findPost(targetId, req.viewer.roomId);
      if (target && target.status !== 'approved') target = null;
    } else {
      [[target]] = await db.query(
        'SELECT id, author_role, author_id, author_name, body FROM feed_comments WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL',
        [targetId, req.viewer.roomId],
      );
    }
    if (!target) return fail(res, 404, 'NOT_FOUND', 'This is no longer available.');
    if (isMine(target, req.viewer)) return fail(res, 400, 'VALIDATION_ERROR', 'You cannot report your own post or comment.');
    const [result] = await db.query(
      'INSERT IGNORE INTO feed_reports (target_type, target_id, reporter_key) VALUES (?, ?, ?)',
      [targetType, targetId, req.viewer.key],
    );
    if (result.affectedRows) {
      const [[open]] = await db.query(
        'SELECT COUNT(*) AS total FROM feed_reports WHERE target_type = ? AND target_id = ? AND resolved_at IS NULL',
        [targetType, targetId],
      );
      if (Number(open.total) === 1) {
        await notifySupervisors({
          gameRoomId: req.viewer.roomId,
          title: `Community ${targetType} reported`,
          message: `A member reported a ${targetType} by ${target.author_name}.`,
          eventKey: `feed-report:${targetType}:${targetId}:${Date.now()}`,
          actionUrl: '/supervisor/community?tab=approvals',
          metadata: { kind: 'feed_report', targetType, targetId, actionLabel: 'Review report' },
        });
      }
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('report feed content failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to send your report.');
  }
});

// ---------- Supervisors: approvals and reports ----------

router.get('/manage/summary', requireStaff, async (req, res) => {
  try {
    const [[pending]] = await db.query(
      "SELECT COUNT(*) AS total FROM feed_posts WHERE game_room_id = ? AND status = 'pending' AND deleted_at IS NULL",
      [req.viewer.roomId],
    );
    const [[reports]] = await db.query(
      `SELECT COUNT(DISTINCT r.target_type, r.target_id) AS total FROM feed_reports r ${REPORT_ROOM_JOIN}
       WHERE r.resolved_at IS NULL AND ${REPORT_ROOM_SQL} = ?`,
      [req.viewer.roomId],
    );
    return res.json({ success: true, pendingPosts: Number(pending.total) || 0, openReports: Number(reports.total) || 0 });
  } catch (error) {
    console.error('load feed summary failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load the approvals count.');
  }
});

router.use('/manage/rewards', requireStaff, rewardsManageRouter);

router.get('/manage/pending', requireStaff, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT ${POST_COLUMNS} FROM feed_posts p WHERE p.game_room_id = ? AND p.status = 'pending' AND p.deleted_at IS NULL ORDER BY p.id ASC LIMIT 50`,
      [req.viewer.roomId],
    );
    return res.json({ success: true, posts: await hydratePosts(rows, req.viewer), autoDeclineDays: PENDING_DAYS });
  } catch (error) {
    console.error('load pending feed posts failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load posts waiting for approval.');
  }
});

async function reviewPost(req, res, approve) {
  const id = positiveId(req.params.id);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!id) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid post.');
  if (!approve && (!reason || reason.length > DECLINE_REASON_MAX)) {
    return fail(res, 400, 'VALIDATION_ERROR', `Give a reason of up to ${DECLINE_REASON_MAX} characters. The member will see it.`);
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[row]] = await conn.query(
      "SELECT id, author_role, author_id, author_name, body FROM feed_posts WHERE id = ? AND game_room_id = ? AND status = 'pending' AND deleted_at IS NULL FOR UPDATE",
      [id, req.viewer.roomId],
    );
    if (!row) {
      await conn.rollback();
      return fail(res, 409, 'ALREADY_REVIEWED', 'Another supervisor already handled this post, or it was deleted.');
    }
    let keys = [];
    if (approve) {
      await conn.query(
        "UPDATE feed_posts SET status = 'approved', published_at = NOW(), reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [req.viewer.name, id],
      );
    } else {
      await conn.query(
        "UPDATE feed_posts SET status = 'declined', decline_reason = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
        [reason, req.viewer.name, id],
      );
      keys = await removePostImages(id, conn);
    }
    await createNotification({
      connection: conn,
      gameRoomId: req.viewer.roomId,
      recipientRole: 'customer',
      recipientId: row.author_id,
      title: approve ? 'Your post is live' : 'Your post was not approved',
      message: approve ? 'Your community post was approved and everyone can see it now.' : `Reason: ${reason}`,
      type: approve ? 'success' : 'info',
      eventKey: `feed-review:${id}`,
      actionUrl: approve ? `/customer/feed/${id}` : '/customer/feed/new',
      metadata: { kind: 'feed_review', postId: id, approved: approve, actionLabel: approve ? 'See your post' : 'Write a new post' },
    });
    await writeAuditLog(req.user, approve ? 'feed_post_approved' : 'feed_post_declined', 'feed_post', id, {
      author: row.author_name,
      text: snippet(row.body),
      ...(approve ? {} : { reason }),
    }, conn);
    await conn.commit();
    await removeStoredImages(keys);
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback();
    console.error('review feed post failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to save your decision.');
  } finally {
    conn.release();
  }
}

router.post('/manage/posts/:id/approve', requireStaff, (req, res) => reviewPost(req, res, true));
router.post('/manage/posts/:id/decline', requireStaff, express.json({ limit: '2kb' }), (req, res) => reviewPost(req, res, false));

router.get('/manage/reports', requireStaff, async (req, res) => {
  try {
    const [groups] = await db.query(
      `SELECT r.target_type, r.target_id, COUNT(*) AS reports, TIMESTAMPDIFF(SECOND, MIN(r.created_at), NOW()) AS seconds_ago
       FROM feed_reports r ${REPORT_ROOM_JOIN}
       WHERE r.resolved_at IS NULL AND ${REPORT_ROOM_SQL} = ?
       GROUP BY r.target_type, r.target_id ORDER BY MIN(r.created_at) ASC LIMIT 50`,
      [req.viewer.roomId],
    );
    const items = [];
    for (const group of groups) {
      const targetId = Number(group.target_id);
      if (group.target_type === 'post') {
        const row = await findPost(targetId, req.viewer.roomId);
        if (!row) continue;
        const [post] = await hydratePosts([row], req.viewer);
        items.push({ targetType: 'post', targetId, reports: Number(group.reports), secondsAgo: Number(group.seconds_ago), post });
      } else {
        const [[row]] = await db.query(
          `SELECT ${COMMENT_COLUMNS}, p.body AS post_body FROM feed_comments c JOIN feed_posts p ON p.id = c.post_id
           WHERE c.id = ? AND c.game_room_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
          [targetId, req.viewer.roomId],
        );
        if (!row) continue;
        await addAuthors([row], req.viewer.roomId);
        items.push({
          targetType: 'comment', targetId, reports: Number(group.reports), secondsAgo: Number(group.seconds_ago),
          comment: { ...mapComment(row, req.viewer), postSnippet: snippet(row.post_body, 40) },
        });
      }
    }
    return res.json({ success: true, reports: items });
  } catch (error) {
    console.error('load feed reports failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load reports.');
  }
});

router.post('/manage/reports/resolve', requireStaff, express.json({ limit: '1kb' }), async (req, res) => {
  const { targetType, action } = req.body || {};
  const targetId = positiveId(req.body?.targetId);
  if (!['post', 'comment'].includes(targetType) || !targetId || !['remove', 'keep'].includes(action)) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Invalid request.');
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    let keys = [];
    let details = {};
    // Only reports about this room's posts and comments, even ones already deleted.
    const [[owner]] = await conn.query(
      `SELECT game_room_id FROM ${targetType === 'post' ? 'feed_posts' : 'feed_comments'} WHERE id = ?`,
      [targetId],
    );
    if (!owner || Number(owner.game_room_id) !== req.viewer.roomId) {
      await conn.rollback();
      return fail(res, 404, 'NOT_FOUND', 'This is no longer available.');
    }
    if (targetType === 'post') {
      const row = await findPost(targetId, req.viewer.roomId, conn);
      if (row) details = { author: row.author_name, text: snippet(row.body) };
      if (row && action === 'remove') keys = await deletePost(targetId, conn);
    } else {
      const [[row]] = await conn.query('SELECT author_name, body FROM feed_comments WHERE id = ? AND deleted_at IS NULL', [targetId]);
      if (row) details = { author: row.author_name, text: snippet(row.body) };
      if (row && action === 'remove') await deleteComment(targetId, conn);
    }
    await conn.query(
      'UPDATE feed_reports SET resolved_at = CURRENT_TIMESTAMP, resolved_by = ?, resolution = ? WHERE target_type = ? AND target_id = ? AND resolved_at IS NULL',
      [req.viewer.name, action === 'remove' ? 'removed' : 'kept', targetType, targetId],
    );
    await writeAuditLog(req.user, action === 'remove' ? `feed_${targetType}_removed` : 'feed_report_kept', `feed_${targetType}`, targetId, { ...details, fromReport: true }, conn);
    await conn.commit();
    await removeStoredImages(keys);
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback();
    console.error('resolve feed report failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to save your decision.');
  } finally {
    conn.release();
  }
});

// Newest comments on all posts, for supervisors to keep an eye on.
router.get('/manage/comments', requireStaff, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT ${COMMENT_COLUMNS}, p.body AS post_body FROM feed_comments c JOIN feed_posts p ON p.id = c.post_id
       WHERE c.game_room_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'approved'
       ORDER BY c.id DESC LIMIT 30`,
      [req.viewer.roomId],
    );
    await addAuthors(rows, req.viewer.roomId);
    return res.json({ success: true, comments: rows.map((row) => ({ ...mapComment(row, req.viewer), postSnippet: snippet(row.post_body, 40) })) });
  } catch (error) {
    console.error('load latest feed comments failed:', error);
    return fail(res, 500, 'SERVER_ERROR', 'Unable to load comments.');
  }
});

// ---------- Clean-up ----------

// Hourly: posts nobody reviewed in PENDING_DAYS are declined (pictures deleted, member told),
// and pictures uploaded but never sent are deleted after a day.
async function cleanUpFeed() {
  const [stale] = await db.query(
    `SELECT id, author_id, game_room_id FROM feed_posts WHERE status = 'pending' AND deleted_at IS NULL
     AND created_at < DATE_SUB(NOW(), INTERVAL ${PENDING_DAYS} DAY) LIMIT 200`,
  );
  for (const post of stale) {
    const conn = await db.getConnection();
    let keys = [];
    try {
      await conn.beginTransaction();
      const [result] = await conn.query(
        "UPDATE feed_posts SET status = 'declined', decline_reason = ?, reviewed_by = 'Automatic', reviewed_at = NOW() WHERE id = ? AND status = 'pending'",
        [`Not reviewed within ${PENDING_DAYS} days.`, post.id],
      );
      if (result.affectedRows) {
        keys = await removePostImages(post.id, conn);
        await createNotification({
          connection: conn,
          gameRoomId: post.game_room_id,
          recipientRole: 'customer',
          recipientId: post.author_id,
          title: 'Your post was not approved',
          message: `Nobody could review your post within ${PENDING_DAYS} days. Please share it again.`,
          eventKey: `feed-review:${post.id}`,
          actionUrl: '/customer/feed/new',
          metadata: { kind: 'feed_review', postId: Number(post.id), approved: false, actionLabel: 'Write a new post' },
        });
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
    await removeStoredImages(keys);
  }

  const [orphans] = await db.query(
    'SELECT id, image_key FROM feed_images WHERE post_id IS NULL AND created_at < DATE_SUB(NOW(), INTERVAL 1 DAY) LIMIT 500',
  );
  if (orphans.length) {
    await db.query('DELETE FROM feed_images WHERE id IN (?)', [orphans.map((row) => row.id)]);
    await removeStoredImages(orphans.map((row) => row.image_key));
  }
  return { declined: stale.length, orphanPictures: orphans.length };
}

function startFeedCleanup() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await cleanUpFeed(); } catch (error) { console.error('community feed clean-up failed:', error); } finally { running = false; }
  };
  run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
}

module.exports = { router, startFeedCleanup, cleanUpFeed, shortName, initials, MAX_IMAGES, MAX_PENDING_POSTS };

// "First 100 to comment on this post get $5": on the Promos page a supervisor writes a post and
// chooses an amount, a number of spots and how long it runs (days, hours and minutes). Switching it on posts it to the
// community feed; switching it off ends the reward. One runs at a time in a game room. The points
// are given as soon as a player comments; nobody approves them.
//
// feed_comment_rewards holds one row per rewarded post. Comments on that post lock it, so they are
// handled one after the other and there are never more winners than spots. feed_comment_awards has
// one row per post and player (a unique key), so nobody wins twice, also after deleting a comment.
// The points count toward a player's balance while the row is 'given' (see getPointsSummary).
const express = require('express');
const db = require('./db');
const { requireMaster } = require('./masterOnly');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { loadConfig } = require('./gameCredit');
const { allowed, bonusStatus, heldBy, money } = require('./bonusRules');

const LIMITS = { amount: 100, spots: 1000, days: 30 };
const MISSIONS_SHOWN = 5;

const whole = (value, max) => Number.isSafeInteger(value) && value >= 1 && value <= max;
const count = (value) => Number(value).toLocaleString('en-US');

// The reward from the new post form: null without one, or what is wrong with it.
function readReward(input) {
  if (input === undefined || input === null) return { reward: null };
  const { amount, spots, days = 0, hours = 0, minutes = 0, noLimit = false } = input;
  if (!whole(amount, LIMITS.amount)) return { error: `The reward must be a whole number of dollars from 1 to ${LIMITS.amount}.` };
  if (!whole(spots, LIMITS.spots)) return { error: `The number of players must be a whole number from 1 to ${count(LIMITS.spots)}.` };
  // Each box may be empty (0), together they are at least a minute and at most LIMITS.days.
  const length = [days, hours, minutes].every((value) => Number.isSafeInteger(value) && value >= 0) ? days * 1440 + hours * 60 + minutes : 0;
  if (!whole(length, LIMITS.days * 1440)) return { error: `The reward must run from 1 minute to ${LIMITS.days} days.` };
  if (typeof noLimit !== 'boolean') return { error: 'Choose whether every tier gets the full points.' };
  return { reward: { amount, spots, minutes: length, noLimit } };
}

const offer = ({ amount, spots }) => (spots === 1 ? `First to comment gets $${amount}` : `First ${count(spots)} to comment get $${amount}`);

const REWARD_COLUMNS = `r.post_id, r.amount_dollars AS amount, r.points, r.spots, r.stopped_at IS NOT NULL AS stopped, r.no_limit,
  TIMESTAMPDIFF(SECOND, NOW(), r.ends_at) AS seconds_left`;

function stateOf(row, taken) {
  if (Number(row.stopped)) return 'stopped';
  if (taken >= Number(row.spots)) return 'full';
  return Number(row.seconds_left) > 0 ? 'open' : 'ended';
}

function mapReward(row, taken, mine) {
  return {
    amount: Number(row.amount), points: Number(row.points), spots: Number(row.spots), taken,
    state: stateOf(row, taken),
    secondsLeft: Math.max(0, Number(row.seconds_left)),
    noLimit: Boolean(Number(row.no_limit)), // every tier gets the full points (see bonusRules.js)
    mine: mine ? { place: mine.status === 'given' ? Number(mine.place) : null, points: Number(mine.points), takenBack: mine.status !== 'given' } : null,
  };
}

// The room's row is locked first, so two presses on the switch cannot both post.
async function isRunning(conn, gameRoomId) {
  await conn.query('SELECT id FROM game_rooms WHERE id = ? FOR UPDATE', [gameRoomId]);
  const [[row]] = await conn.query(
    `SELECT 1 AS running FROM feed_comment_rewards r WHERE r.game_room_id = ? AND r.stopped_at IS NULL AND r.ends_at > NOW()
       AND r.spots > (SELECT COUNT(*) FROM feed_comment_awards w WHERE w.post_id = r.post_id AND w.status = 'given') LIMIT 1`,
    [gameRoomId],
  );
  return Boolean(row);
}

const stopReward = (conn, postId, by) => conn.query('UPDATE feed_comment_rewards SET stopped_at = NOW(), stopped_by = ? WHERE post_id = ? AND stopped_at IS NULL', [by, postId]);

async function addReward(conn, gameRoomId, postId, { amount, spots, minutes, noLimit }, by) {
  const { pointsPerDollar } = await loadConfig(conn, gameRoomId);
  await conn.query(
    `INSERT INTO feed_comment_rewards (post_id, game_room_id, amount_dollars, points, spots, ends_at, created_by, no_limit)
     VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?, ?)`,
    [postId, gameRoomId, amount, amount * pointsPerDollar, spots, minutes, by, noLimit],
  );
}

// Map of post id -> its reward as this player sees it. `phone` is null for staff.
async function rewardsOf(postIds, phone, conn = db) {
  if (!postIds.length) return new Map();
  const [rows] = await conn.query(`SELECT ${REWARD_COLUMNS}, r.game_room_id FROM feed_comment_rewards r WHERE r.post_id IN (?)`, [postIds]);
  if (!rows.length) return new Map();
  const ids = rows.map((row) => row.post_id);
  const [taken] = await conn.query("SELECT post_id, COUNT(*) AS total FROM feed_comment_awards WHERE post_id IN (?) AND status = 'given' GROUP BY post_id", [ids]);
  const [mine] = phone ? await conn.query('SELECT post_id, place, points, status FROM feed_comment_awards WHERE post_id IN (?) AND phone = ?', [ids, phone]) : [[]];
  const takenBy = new Map(taken.map((row) => [Number(row.post_id), Number(row.total)]));
  const mineBy = new Map(mine.map((row) => [Number(row.post_id), row]));
  const rewards = new Map(rows.map((row) => {
    const id = Number(row.post_id);
    return [id, mapReward(row, takenBy.get(id) || 0, mineBy.get(id))];
  }));
  // A player who can get nothing free now reads that on the post, before commenting for it.
  if (phone && [...rewards.values()].some((reward) => reward.state === 'open' && !reward.mine)) {
    const bonus = await bonusStatus(conn, phone, rows[0].game_room_id);
    for (const reward of rewards.values()) {
      const blocked = heldBy(bonus, reward.noLimit);
      if (blocked) reward.blocked = blocked;
    }
  }
  return rewards;
}

const lockReward = async (conn, postId) => {
  const [[row]] = await conn.query(`SELECT ${REWARD_COLUMNS}, r.game_room_id FROM feed_comment_rewards r WHERE r.post_id = ? FOR UPDATE`, [postId]);
  return row || null;
};

// Read with a lock, so it sees what the comment before this one has just saved.
async function usedPlaces(conn, postId) {
  const [rows] = await conn.query("SELECT place FROM feed_comment_awards WHERE post_id = ? AND status = 'given' FOR UPDATE", [postId]);
  return new Set(rows.map((row) => Number(row.place)));
}

function firstFree(used) {
  let place = 1;
  while (used.has(place)) place += 1;
  return place;
}

const tellPlayer = (conn, gameRoomId, phone, postId, notice) => createNotification({
  connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, actionUrl: `/customer/feed/${postId}`,
  metadata: { kind: 'comment_reward', postId, actionLabel: 'See the post' }, ...notice,
});

// Saves a comment with `insertComment` (which returns its id) and, when the post still has a
// reward this player can win, gives it. Both are saved together or not at all.
async function commentAndReward({ gameRoomId, postId, phone, insertComment }) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const row = await lockReward(conn, postId);
    const commentId = await insertComment(conn);
    if (row && phone) {
      const [[before]] = await conn.query('SELECT id FROM feed_comment_awards WHERE post_id = ? AND phone = ? FOR UPDATE', [postId, phone]);
      const used = await usedPlaces(conn, postId);
      // Nobody takes a spot without getting something: locked, or a Bronze player's month is full.
      const bonus = !before && stateOf(row, used.size) === 'open' ? await bonusStatus(conn, phone, gameRoomId) : null;
      const points = bonus ? allowed(bonus, Number(row.points), Boolean(Number(row.no_limit))) : 0;
      if (points) {
        const place = firstFree(used);
        await conn.query(
          "INSERT INTO feed_comment_awards (post_id, game_room_id, phone, comment_id, place, points, status, outside_limit) VALUES (?, ?, ?, ?, ?, ?, 'given', ?)",
          [postId, gameRoomId, phone, commentId, place, points, Number(row.no_limit)],
        );
        await tellPlayer(conn, gameRoomId, phone, postId, {
          title: `You got ${count(points)} points 🎉`, type: 'success', eventKey: `comment-reward:${postId}:given`,
          message: `You were number ${count(place)} to comment, so you got ${money((points * Number(row.amount)) / Number(row.points))}.`,
        });
        if (used.size + 1 === Number(row.spots)) await tellFull(conn, gameRoomId, postId, row);
      }
    }
    await conn.commit();
    return commentId;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Once per post, also when a spot came free and was taken again.
async function tellFull(conn, gameRoomId, postId, row) {
  const eventKey = `comment-reward:${postId}:full`;
  const [[told]] = await conn.query("SELECT 1 AS found FROM notifications WHERE game_room_id = ? AND recipient_role = 'supervisor' AND event_key = ? LIMIT 1", [gameRoomId, eventKey]);
  if (told) return;
  await notifySupervisors({
    connection: conn, gameRoomId, eventKey, title: 'Comment reward is finished',
    message: `${offer(row)}: all spots are taken. It cost up to $${count(row.amount * row.spots)}.`,
    actionUrl: `/supervisor/promos?comments=${postId}`, metadata: { kind: 'comment_reward', postId, actionLabel: 'See winners' },
  });
}

// "3 days", "30 hours", "1 hour 30 minutes", rounded up. The same as timeLeft in the app.
function timeLeft(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const part = (number, name) => `${number} ${name}${number === 1 ? '' : 's'}`;
  if (seconds >= 172800) return part(Math.ceil(seconds / 86400), 'day');
  if (seconds >= 86400) return part(Math.ceil(seconds / 3600), 'hour');
  if (minutes < 60) return part(minutes, 'minute');
  return part(Math.floor(minutes / 60), 'hour') + (minutes % 60 ? ` ${part(minutes % 60, 'minute')}` : '');
}

// The rewarded posts a player can still win, or has won while they run, as Daily Missions.
async function rewardMissions(phone, gameRoomId) {
  const [rows] = await db.query(
    `SELECT p.id, p.author_name FROM feed_comment_rewards r JOIN feed_posts p ON p.id = r.post_id
     WHERE r.game_room_id = ? AND r.stopped_at IS NULL AND r.ends_at > NOW() AND p.status = 'approved' AND p.deleted_at IS NULL
     ORDER BY r.ends_at, p.id LIMIT 20`,
    [gameRoomId],
  );
  const rewards = await rewardsOf(rows.map((row) => Number(row.id)), phone);
  return rows.map((row) => ({ row, reward: rewards.get(Number(row.id)) }))
    .filter(({ reward }) => (reward.mine ? !reward.mine.takenBack : reward.state === 'open' && !reward.blocked))
    .slice(0, MISSIONS_SHOWN)
    .map(({ row, reward }) => {
      const left = reward.spots - reward.taken;
      return {
        id: `comment-${row.id}`, title: offer(reward), missionType: 'Comment', status: 'Active',
        description: reward.mine
          ? `You were number ${count(reward.mine.place)} to comment on ${row.author_name}'s post.`
          : `Comment on ${row.author_name}'s post. ${count(left)} spot${left === 1 ? '' : 's'} left, ends in ${timeLeft(reward.secondsLeft)}.`,
        target: 1, progress: reward.mine ? 1 : 0, completed: Boolean(reward.mine), reward: `${reward.points} points`,
        link: `/customer/feed/${row.id}`,
      };
    });
}

// ---------- Supervisors (mounted behind the feed's own staff check) ----------

const manageRouter = express.Router();
const refuse = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return refuse(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
};

// The rewards of the room, newest first, for the Promos page.
manageRouter.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT r.post_id, p.body, r.created_by, r.stopped_by, TIMESTAMPDIFF(SECOND, r.created_at, NOW()) AS seconds_ago
       FROM feed_comment_rewards r JOIN feed_posts p ON p.id = r.post_id WHERE r.game_room_id = ? ORDER BY r.post_id DESC LIMIT 40`,
      [req.viewer.roomId],
    );
    const [rewards, { pointsPerDollar }] = await Promise.all([rewardsOf(rows.map((row) => Number(row.post_id)), null), loadConfig(db, req.viewer.roomId)]);
    return res.json({
      success: true, pointsPerDollar, limits: LIMITS,
      rewards: rows.map((row) => ({
        postId: Number(row.post_id), body: row.body, startedBy: row.created_by || '', stoppedBy: row.stopped_by || '',
        secondsAgo: Math.max(0, Number(row.seconds_ago) || 0), ...rewards.get(Number(row.post_id)),
      })),
    });
  } catch (error) {
    return serverError(res, 'load comment rewards', error);
  }
});

manageRouter.get('/:postId', async (req, res) => {
  try {
    const postId = Number(req.params.postId) || 0;
    const [rows] = await db.query(
      `SELECT w.id, w.phone, w.place, w.points, w.status, w.decided_by, TIMESTAMPDIFF(SECOND, w.created_at, NOW()) AS seconds_ago, a.name, c.body, c.deleted_at
       FROM feed_comment_awards w
       LEFT JOIN applications a ON a.phone = w.phone AND a.game_room_id = w.game_room_id
       LEFT JOIN feed_comments c ON c.id = w.comment_id
       WHERE w.post_id = ? AND w.game_room_id = ? ORDER BY w.status, w.place, w.id`,
      [postId, req.viewer.roomId],
    );
    return res.json({
      success: true,
      winners: rows.map((row) => ({
        id: Number(row.id), name: row.name || 'Player', phone: row.phone, place: row.place === null ? null : Number(row.place), points: Number(row.points),
        takenBack: row.status !== 'given', decidedBy: row.decided_by || '', secondsAgo: Math.max(0, Number(row.seconds_ago) || 0),
        comment: row.body || '', commentDeleted: Boolean(row.deleted_at),
      })),
    });
  } catch (error) {
    return serverError(res, 'load comment reward winners', error);
  }
});

// Runs `work` with the reward's row locked. `work` returns what is wrong, or nothing.
async function change(req, res, what, findPostId, work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const postId = await findPostId(conn);
    const row = postId ? await lockReward(conn, postId) : null;
    const problem = !row || Number(row.game_room_id) !== Number(req.viewer.roomId)
      ? [404, 'NOT_FOUND', 'This reward was not found.'] : await work(conn, row, Number(postId));
    if (problem) {
      await conn.rollback();
      return refuse(res, ...problem);
    }
    await conn.commit();
    return res.json({ success: true, reward: (await rewardsOf([Number(postId)], null)).get(Number(postId)) });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, what, error);
  } finally {
    conn.release();
  }
}

// Ends it early. Everyone who won keeps their points.
manageRouter.post('/:postId/stop', requireMaster, (req, res) => change(req, res, 'stop comment reward', async () => Number(req.params.postId) || 0, async (conn, row, postId) => {
  if (Number(row.stopped)) return [409, 'ALREADY_CHANGED', 'This reward was already stopped.'];
  await stopReward(conn, postId, req.viewer.name);
  await writeAuditLog(req.user, 'feed_reward_stopped', 'feed_post', postId, { reward: offer(row) }, conn);
  return null;
}));

// remove: a spam comment goes, with its points, and the spot comes free. restore: gives the
// points back while there is still a spot (the comment stays removed). The player can never win this post again by commenting.
manageRouter.post('/winners/:id/:action', requireMaster, (req, res, next) => {
  const { action } = req.params;
  if (!['remove', 'restore'].includes(action)) return next();
  let award = null;
  const findPostId = async (conn) => {
    [[award]] = await conn.query('SELECT id, post_id, phone, comment_id, points, status FROM feed_comment_awards WHERE id = ? AND game_room_id = ?', [Number(req.params.id) || 0, req.viewer.roomId]);
    return award?.post_id;
  };
  return change(req, res, `${action} comment reward winner`, findPostId, async (conn, row, postId) => {
    const [[now]] = await conn.query('SELECT status FROM feed_comment_awards WHERE id = ? FOR UPDATE', [award.id]);
    if (now.status !== (action === 'remove' ? 'given' : 'removed')) return [409, 'ALREADY_CHANGED', 'This was already changed. Close the list and open it again.'];
    if (action === 'remove') {
      await conn.query("UPDATE feed_comment_awards SET status = 'removed', place = NULL, decided_by = ? WHERE id = ?", [req.viewer.name, award.id]);
      await conn.query('UPDATE feed_comments SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL', [award.comment_id]);
      await conn.query("UPDATE feed_reports SET resolved_at = CURRENT_TIMESTAMP, resolution = 'removed' WHERE target_type = 'comment' AND target_id = ? AND resolved_at IS NULL", [award.comment_id]);
    } else {
      const used = await usedPlaces(conn, postId);
      if (used.size >= Number(row.spots)) return [409, 'FULL', 'All spots are taken now, so this one cannot be given back.'];
      await conn.query("UPDATE feed_comment_awards SET status = 'given', place = ?, decided_by = ? WHERE id = ?", [firstFree(used), req.viewer.name, award.id]);
    }
    await tellPlayer(conn, req.viewer.roomId, award.phone, postId, action === 'remove'
      ? { title: 'Comment reward taken back', type: 'warning', eventKey: `comment-reward:${postId}:back:${Date.now()}`, message: `Our team removed your comment, so ${count(award.points)} points were taken back.` }
      : { title: `You got ${count(award.points)} points 🎉`, type: 'success', eventKey: `comment-reward:${postId}:again:${Date.now()}`, message: 'Our team gave your comment reward back.' });
    await writeAuditLog(req.user, action === 'remove' ? 'feed_reward_taken_back' : 'feed_reward_given_back', 'customer', award.phone, { reward: offer(row), points: Number(award.points) }, conn);
    return null;
  });
});

module.exports = { LIMITS, readReward, offer, timeLeft, isRunning, stopReward, addReward, rewardsOf, commentAndReward, rewardMissions, manageRouter };

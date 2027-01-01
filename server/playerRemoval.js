// Deleting a player from a game room for good (Damian, 2026-12-28). Only the room's master
// account and the platform owner can. Everything the player had in this room goes: sign-up,
// points, deposits in the app, chats, posts. Their other rooms are not touched, and they can
// sign up again as a new player. PayFe's own record of each payment stays (payfe_transactions, payfe_past_deposits),
// and so do the audit log and what other players earned for inviting them.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { mayActAsMaster } = require('./homeBanners');
const { normalizePhone } = require('./signupService');
const { writeAuditLog } = require('./auditLog');
const { deleteInRounds, removeFiles } = require('./roomOwner');

const KEEP = ['payfe_transactions', 'payfe_past_deposits', 'referrals', 'customers'];

async function removePlayer(conn, phone, roomId, actor) {
  const [[player]] = await conn.query('SELECT name, player_mobile_id FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, roomId]);
  if (!player) return null;
  const column = async (sql, params) => (await conn.query(sql, params))[0].map((row) => row.value);
  const key = `c:${phone}`;
  const mine = [phone, roomId];
  const posts = "SELECT id FROM feed_posts WHERE author_role = 'customer' AND author_id = ? AND game_room_id = ?";
  // Their own comments, and everyone's on their posts.
  const comments = `SELECT id FROM feed_comments WHERE game_room_id = ? AND ((author_role = 'customer' AND author_id = ?) OR post_id IN (${posts}))`;
  const commentIds = await column(comments.replace('SELECT id', 'SELECT id AS value'), [roomId, phone, ...mine]);
  const files = {
    feed: [
      ...await column(`SELECT image_key AS value FROM feed_images WHERE post_id IN (${posts})`, mine),
      ...await column('SELECT image_key AS value FROM lounge_messages WHERE customer_phone = ? AND game_room_id = ? AND image_key IS NOT NULL', mine),
    ],
    chat: await column('SELECT attachment_key AS value FROM support_messages WHERE customer_phone = ? AND game_room_id = ? AND attachment_key IS NOT NULL', mine),
    profile: [],
  };

  if (commentIds.length) {
    await conn.query("DELETE FROM feed_reports WHERE target_type = 'comment' AND target_id IN (?)", [commentIds]);
    await conn.query('DELETE FROM feed_comments WHERE id IN (?)', [commentIds]);
  }
  await conn.query(`DELETE FROM feed_reports WHERE target_type = 'post' AND target_id IN (${posts})`, mine);
  for (const table of ['feed_likes', 'feed_fires']) {
    await conn.query(`DELETE FROM ${table} WHERE post_id IN (${posts}) OR (liker_key = ? AND post_id IN (SELECT id FROM feed_posts WHERE game_room_id = ?))`, [...mine, key, roomId]);
  }
  await conn.query(`DELETE FROM feed_images WHERE post_id IN (${posts})`, mine);
  await conn.query("DELETE FROM feed_posts WHERE author_role = 'customer' AND author_id = ? AND game_room_id = ?", mine);
  await conn.query('DELETE FROM feed_seen WHERE viewer_key = ?', [`${key}@${roomId}`]);
  await conn.query(
    `DELETE FROM lounge_reports WHERE message_id IN (SELECT id FROM lounge_messages WHERE game_room_id = ? AND (customer_phone = ? OR reporter_phone = ?))`,
    [roomId, phone, phone],
  );
  await conn.query("DELETE FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND game_room_id = ?", mine);

  // The other player keeps the points of a rewarded invitation: the deleted one is replaced in
  // that row by a login that does not exist.
  const [invitations] = await conn.query('SELECT id, status, inviter_phone FROM referrals WHERE game_room_id = ? AND (inviter_phone = ? OR friend_phone = ?)', [roomId, phone, phone]);
  for (const row of invitations) {
    if (row.status !== 'rewarded') {
      await conn.query('DELETE FROM referrals WHERE id = ?', [row.id]);
      continue;
    }
    const nobody = `deleted-${row.id}`;
    await conn.query("INSERT IGNORE INTO customers (phone, password_hash) VALUES (?, '!')", [nobody]);
    await conn.query(`UPDATE referrals SET ${row.inviter_phone === phone ? 'inviter_phone' : 'friend_phone'} = ? WHERE id = ?`, [nobody, row.id]);
  }

  // Every table with a player's phone and a room, so one added later is not forgotten.
  const [tables] = await conn.query(
    `SELECT player.table_name AS name, player.column_name AS phone_column FROM information_schema.columns player
     JOIN information_schema.columns room ON room.table_schema = player.table_schema AND room.table_name = player.table_name AND room.column_name = 'game_room_id'
     WHERE player.table_schema = DATABASE() AND player.column_name IN ('phone', 'customer_phone') AND player.table_name NOT IN (?)`,
    [KEEP],
  );
  await deleteInRounds(tables, (table) => conn.query('DELETE FROM ?? WHERE ?? = ? AND game_room_id = ?', [table.name, table.phone_column, phone, roomId]));

  const [[elsewhere]] = await conn.query('SELECT 1 AS found FROM applications WHERE phone = ? LIMIT 1', [phone]);
  if (elsewhere) {
    await conn.query('UPDATE customers SET last_game_room_id = NULL WHERE phone = ? AND last_game_room_id = ?', mine);
  } else {
    files.profile = await column('SELECT profile_image_key AS value FROM customers WHERE phone = ? AND profile_image_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customers other WHERE other.profile_image_key = customers.profile_image_key AND other.phone <> customers.phone)', [phone]);
    await conn.query('DELETE FROM customer_home_screen WHERE phone = ?', [phone]);
    await conn.query('DELETE FROM push_subscriptions WHERE phone = ?', [phone]);
    await conn.query('DELETE FROM player_passkeys WHERE phone = ?', [phone]);
    await conn.query('DELETE FROM customers WHERE phone = ?', [phone]);
  }
  await writeAuditLog(actor, 'player_deleted', 'customer', phone, { name: player.name, playerMobileId: player.player_mobile_id }, conn);
  return { files, name: player.name };
}

const router = express.Router();

router.delete('/:phone', requireSupervisorAuth, async (req, res) => {
  let conn;
  try {
    const roomId = requestRoomId(req);
    if (!(await mayActAsMaster(req))) {
      return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: 'Only the master account can delete players.' });
    }
    conn = await db.getConnection();
    await conn.beginTransaction();
    const removed = await removePlayer(conn, normalizePhone(req.params.phone), roomId, req.user);
    if (!removed) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This player is not in your game room any more.' });
    }
    await conn.commit();
    await removeFiles(removed.files);
    return res.json({ success: true, name: removed.name });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('delete player failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to delete the player. Nothing was deleted. Please try again.' });
  } finally {
    conn?.release();
  }
});

module.exports = { router, removePlayer };

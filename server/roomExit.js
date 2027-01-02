// A player deletes a game room from their list (Damian, 2026-12-28). Their points, tier and
// progress there are lost, and coming back means asking to join again. Nothing is erased:
// staff keep the history, and birthday freeplay, spins and promos already received still count
// as received, so leaving and coming back never pays twice. player_room_exits holds the last
// time each player left: what they earned until then no longer counts.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, signCustomerToken } = require('./auth');
const { listMemberships, requestRoomId } = require('./gameRooms');
const { getPointsSummary } = require('./gameCredit');
const { pickLoginRoom } = require('./signupService');
const { keepClock } = require('./disableRule');
const { recountPlayers } = require('./tierPeriod');
const { notifySupervisors } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');
const { toEasternWallTime } = require('./easternTime');

const router = express.Router();

async function roomToLeave(conn, req) {
  const id = Number(req.params.id);
  return (await listMemberships(req.customerPhone, conn)).find((room) => room.gameRoomId === id && room.status !== 'rejected') || null;
}

async function waitingCredit(conn, phone, roomId) {
  const [rows] = await conn.query("SELECT 1 FROM game_credit_requests WHERE customer_phone = ? AND game_room_id = ? AND status = 'pending' LIMIT 1", [phone, roomId]);
  return rows.length > 0;
}

const notAMember = (res) => res.status(404).json({ success: false, code: 'NOT_A_MEMBER', message: 'You are not a member of this game room.' });

// What the player is about to lose, for the warning.
router.get('/:id/leave', requireCustomerAuth, async (req, res) => {
  try {
    const room = await roomToLeave(db, req);
    if (!room) return notAMember(res);
    const { available } = await getPointsSummary(req.customerPhone, room.gameRoomId);
    return res.json({ success: true, points: available, creditWaiting: await waitingCredit(db, req.customerPhone, room.gameRoomId) });
  } catch (error) {
    console.error('check leaving a game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check this game room. Please try again.' });
  }
});

router.post('/:id/leave', requireCustomerAuth, async (req, res) => {
  const phone = req.customerPhone;
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const room = await roomToLeave(conn, req);
    if (!room) {
      await conn.rollback();
      return notAMember(res);
    }
    const roomId = room.gameRoomId;
    const mine = [phone, roomId];
    const [[player]] = await conn.query('SELECT name FROM applications WHERE phone = ? AND game_room_id = ? FOR UPDATE', mine);
    if (await waitingCredit(conn, phone, roomId)) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'CREDIT_WAITING', message: 'You have a game credit request waiting there. Cancel it, or wait until staff finish it, and then delete the room.' });
    }
    const { available } = await getPointsSummary(phone, roomId, conn);
    await keepClock(conn, phone, roomId);
    // The three clocks the reward tables use.
    await conn.query(
      `INSERT INTO player_room_exits (phone, game_room_id, left_at, left_at_utc, left_at_eastern, points_lost)
       VALUES (?, ?, NOW(), UTC_TIMESTAMP(), ?, ?)
       ON DUPLICATE KEY UPDATE left_at = VALUES(left_at), left_at_utc = VALUES(left_at_utc), left_at_eastern = VALUES(left_at_eastern), points_lost = VALUES(points_lost)`,
      [...mine, toEasternWallTime(new Date().toISOString()), available],
    );
    await conn.query("UPDATE applications SET status = 'rejected', left_at = NOW(), removed_by = NULL WHERE phone = ? AND game_room_id = ?", mine);
    await conn.query('UPDATE customer_usage SET tier_override = NULL, tier_override_up = 0, tier_override_by = NULL WHERE phone = ? AND game_room_id = ?', mine);
    await recountPlayers(conn, roomId, { phone });
    // A sign-up still waiting for approval has nothing left to approve.
    await conn.query(
      `UPDATE notifications SET metadata = JSON_SET(metadata, '$.superseded', true)
       WHERE recipient_role = 'supervisor' AND game_room_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.kind')) = 'signup'
         AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.phone')) = ?`,
      [roomId, phone],
    );
    await notifySupervisors({
      connection: conn,
      gameRoomId: roomId,
      title: 'A player left',
      message: `${player.name} deleted your game room from their list${available ? ` and gave up ${available.toLocaleString('en-US')} points` : ''}.`,
      eventKey: `left:${roomId}:${phone}:${Date.now()}`,
      actionUrl: '/supervisor/customers',
      metadata: { kind: 'player_left', actionLabel: 'Player Details' },
    });
    await writeAuditLog({ role: 'customer', name: player.name, gameRoomId: roomId }, 'player_left_room', 'customer', phone, { gameRoom: room.name, pointsLost: available }, conn);

    // Whoever deletes the room they have open gets a sign-in for another one, if there is one.
    const next = await pickLoginRoom(phone, conn);
    const keeps = roomId !== requestRoomId(req);
    const gameRoomId = keeps ? requestRoomId(req) : next.gameRoomId;
    await conn.query('UPDATE customers SET last_game_room_id = ? WHERE phone = ? AND last_game_room_id = ?', [gameRoomId, phone, roomId]);
    await conn.commit();
    return res.json({
      success: true, pointsLost: available, gameRoomId, gameRooms: next.memberships,
      token: gameRoomId && !keeps ? signCustomerToken(phone, gameRoomId) : null,
    });
  } catch (error) {
    await conn?.rollback().catch(() => {});
    console.error('leave game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to delete this game room. Nothing was lost. Please try again.' });
  } finally {
    conn?.release();
  }
});

module.exports = { router };

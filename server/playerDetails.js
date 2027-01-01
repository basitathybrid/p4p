// "Verify your account": a player waiting for approval checks and sends their own details to that
// room's staff, who then approve them. Their phone number was already checked by text at sign-up.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { getApplication } = require('./signupService');
const { readClaimMobileId } = require('./mobileId');
const { notifySupervisors } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');

const router = express.Router();
const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// { details } or { field, problem }
function readDetails(body, player) {
  const [name, email] = [text(body?.name), text(body?.email)];
  if (name.length > 120 || !/^[A-Za-z][A-Za-z '.-]*$/.test(name)) return { field: 'name', problem: 'Enter your full name, using letters only.' };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { field: 'email', problem: 'Enter a valid email address.' };
  const { mobileId, problem } = readClaimMobileId(body?.playerMobileId, player);
  if (problem) return { field: 'playerMobileId', problem: text(body?.playerMobileId) ? problem : 'Enter your Mobile ID. No Mobile ID yet? Request a game account below.' };
  return { details: { name, email, mobileId } };
}

router.put('/', requireCustomerAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const [phone, gameRoomId] = [req.customerPhone, requestRoomId(req)];
  try {
    const [[room]] = await db.query('SELECT room_code FROM game_rooms WHERE id = ?', [gameRoomId]);
    const { details, field, problem } = readDetails(req.body, { roomCode: room?.room_code, phone });
    if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', field, message: problem });
    const before = await getApplication(phone, gameRoomId);
    const [result] = await db.query(
      `UPDATE applications SET name = ?, email = ?, player_mobile_id = ?, details_sent_at = NOW()
       WHERE phone = ? AND game_room_id = ? AND status = 'pending_review'`,
      [details.name, details.email, details.mobileId, phone, gameRoomId],
    );
    if (!result.affectedRows) return res.status(409).json({ success: false, code: 'NOT_WAITING', message: 'Your request was already answered. Please open the page again.' });
    // The staff hear about it once; a later correction only changes what they see.
    if (!before.detailsSentAt) {
      await notifySupervisors({
        gameRoomId, assigned: true, title: 'Player details to check', message: `${details.name} sent their details and is waiting for your approval.`,
        eventKey: `player-details:${gameRoomId}:${phone}:${Date.now()}`, actionUrl: `/supervisor/approvals?application=${encodeURIComponent(phone)}&room=${gameRoomId}#pending-applications`,
        metadata: { kind: 'player_details', phone, actionLabel: 'Open pending sign-ups' },
      });
    }
    await writeAuditLog({ role: 'customer', name: 'Player (from the app)', gameRoomId }, 'player_details_sent', 'customer', phone, {});
    return res.json({ success: true, application: await getApplication(phone, gameRoomId) });
  } catch (error) {
    console.error('save player details failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your details. Please try again.' });
  }
});

module.exports = { router, readDetails };

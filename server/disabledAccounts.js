// What goes with the 30-day rule (disableRule.js): the warnings to players, and a master account
// opening an account by hand.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { createNotification } = require('./notificationService');
const { normalizePhone } = require('./signupService');
const { DISABLE_DAYS, accountOf, accountsOf } = require('./disableRule');

const HOUR_MS = 3600000;
const WARN_DAYS = [1, 7]; // the closest first
const CHECK_EVERY_MS = 15 * 60000;

const endText = (at) => `${new Date(at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`;

// Pure: the message a player should have by now, or null. `stage` makes each one go out once per 30 days.
function messageFor(account, roomName, now = new Date()) {
  if (!account.disablesAt) return null;
  const left = Date.parse(account.disablesAt) - now.getTime();
  if (left <= 0 && !account.disabled) return null;
  if (left <= 0) {
    return { stage: 'off', title: 'Your account is disabled', message: `No load to ${roomName} in ${DISABLE_DAYS} days. Load to open it again. You can still claim your points.` };
  }
  const days = WARN_DAYS.find((value) => left <= value * 24 * HOUR_MS);
  if (!days) return null;
  const inDays = Math.ceil(left / (24 * HOUR_MS));
  return {
    stage: String(days), title: inDays === 1 ? 'Load today to keep your account' : `Load within ${inDays} days to keep your account`,
    message: `Your ${roomName} account is disabled on ${endText(account.disablesAt)} if you do not load before then.`,
  };
}

const eventKeyFor = (roomId, account, stage) => `account-${stage}:${roomId}:${Math.round(Date.parse(account.disablesAt) / 1000)}`;

// Once a player loads or is let in again, the earlier warnings count as read: the bell shows only what is so now.
async function clearOldWarnings(phone, roomId) {
  const [rows] = await db.query(
    "SELECT id, event_key AS eventKey FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND game_room_id = ? AND read_at IS NULL AND event_key REGEXP '^account-(off|1|7):'",
    [phone, roomId],
  );
  if (!rows.length) return;
  const account = await accountOf(phone, roomId);
  const now = account.disablesAt && eventKeyFor(roomId, account, 'x').split(':').pop();
  const old = rows.filter((row) => row.eventKey.split(':').pop() !== now).map((row) => row.id);
  if (old.length) await db.query('UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id IN (?)', [old]);
}

async function warnRoom(room, now = new Date()) {
  let sent = 0;
  for (const [phone, account] of await accountsOf(room.id, db, now)) {
    const notice = messageFor(account, room.name, now);
    if (!notice) continue;
    const eventKey = eventKeyFor(room.id, account, notice.stage);
    const [[told]] = await db.query("SELECT 1 AS found FROM notifications WHERE recipient_role = 'customer' AND recipient_id = ? AND event_key = ? LIMIT 1", [phone, eventKey]);
    if (told) continue;
    await createNotification({
      recipientRole: 'customer', recipientId: phone, gameRoomId: room.id, title: notice.title, message: notice.message, eventKey,
      actionUrl: '/customer', metadata: { kind: 'account_disabling' },
    });
    sent += 1;
  }
  return sent;
}

async function warnPlayers(now = new Date()) {
  const [rooms] = await db.query('SELECT id, name FROM game_rooms WHERE is_active = 1');
  let sent = 0;
  // A room that fails must not hold up the others.
  for (const room of rooms) {
    try { sent += await warnRoom(room, now); } catch (error) { console.error(`warn players of room ${room.id} failed:`, error); }
  }
  return sent;
}

function startAccountJobs() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await warnPlayers(); } catch (error) { console.error('account warnings failed:', error); } finally { running = false; }
  };
  setTimeout(run, 60000).unref();
  setInterval(run, CHECK_EVERY_MS).unref();
}

// 30 new days for a disabled player, from now. `user` is who does it.
async function openAccount(user, phone, roomId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[player]] = await conn.query("SELECT a.name, r.name AS room FROM applications a JOIN game_rooms r ON r.id = a.game_room_id WHERE a.phone = ? AND a.game_room_id = ? AND a.status = 'approved' AND a.left_at IS NULL FOR UPDATE", [phone, roomId]);
    if (!player) {
      await conn.rollback();
      return { refused: [404, 'NOT_FOUND', 'This player is not in your game room.'] };
    }
    if (!(await accountOf(phone, roomId, conn)).disabled) {
      await conn.rollback();
      return { refused: [409, 'NOT_DISABLED', 'This account is already open.'] };
    }
    const by = String(user.name || user.username || 'Supervisor').slice(0, 255);
    await conn.query(
      `INSERT INTO account_clocks (phone, game_room_id, opened_at_utc, opened_by) VALUES (?, ?, UTC_TIMESTAMP(), ?)
       ON DUPLICATE KEY UPDATE opened_at_utc = VALUES(opened_at_utc), opened_by = VALUES(opened_by)`, [phone, roomId, by],
    );
    const account = await accountOf(phone, roomId, conn);
    await createNotification({
      connection: conn, recipientRole: 'customer', recipientId: phone, gameRoomId: roomId, title: 'Your account is open again',
      message: `The staff of ${player.room} opened your account. Load before ${endText(account.disablesAt)} to keep it.`,
      eventKey: `account-opened:${roomId}:${Date.now()}`, actionUrl: '/customer', metadata: { kind: 'account_opened' },
    });
    await writeAuditLog(user, 'account_opened', 'customer', phone, { name: player.name, openUntil: account.disablesAt }, conn);
    await conn.commit();
    return { account };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

const router = express.Router();
router.post('/:phone/open', requireSupervisorAuth, requireMaster, async (req, res) => {
  try {
    const { refused, account } = await openAccount(req.user, normalizePhone(req.params.phone), requestRoomId(req));
    if (refused) return res.status(refused[0]).json({ success: false, code: refused[1], message: refused[2] });
    return res.json({ success: true, disabled: account.disabled, disablesAt: account.disablesAt });
  } catch (error) {
    console.error('open account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to open this account. Please try again.' });
  }
});

module.exports = { router, clearOldWarnings, eventKeyFor, messageFor, openAccount, startAccountJobs, warnPlayers };

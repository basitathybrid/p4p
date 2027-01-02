// The Sign Up Scanner: a supervisor scans the QR code on a player's Perk Pass and the player is put
// on this game room's waiting list, as if they had added the room themselves. Staff still approve them.
//
// The player's own code is not secret, it is in the invitation link they share. So the QR code on
// their screen also holds a mark that is only good for some minutes: a scan proves that the player is
// showing their pass right now, and staff cannot add someone (or see who they are) from a shared link.
const crypto = require('crypto');
const express = require('express');
const { BANNED_STAFF } = require('./bans');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { getApplication, joinGameRoom } = require('./signupService');
const { createNotification } = require('./notificationService');
const { writeAuditLog } = require('./auditLog');

const MARK_MINUTES = 5;
const MARKS_ACCEPTED = 3; // the newest and the two before it: good for 10 to 15 minutes
const SCANS_PER_MINUTE = 40;

const markFor = (code, turn) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`perk-pass-mark:${code}:${turn}`).digest('base64url').slice(0, 8);
const turnAt = (now) => Math.floor(now / (MARK_MINUTES * 60 * 1000));
const passMark = (code, now = Date.now()) => markFor(code, turnAt(now));

function isFreshMark(code, mark, now = Date.now()) {
  const given = Buffer.from(String(mark || ''));
  return Array.from({ length: MARKS_ACCEPTED }, (_, back) => Buffer.from(markFor(code, turnAt(now) - back)))
    .some((good) => good.length === given.length && crypto.timingSafeEqual(good, given));
}

// What was scanned: { code, mark }, { roomCode } for a game room's own link, or null. Only the parts
// of the address are read; it is never opened.
function readScan(text) {
  const value = String(text ?? '').trim();
  if (!value || value.length > 500) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const room = url.pathname.match(/^\/r\/(\d{7})\/?$/);
  if (room) return { roomCode: room[1] };
  if (!/^\/signup\/?$/.test(url.pathname)) return null;
  const code = String(url.searchParams.get('ref') || url.searchParams.get('pass') || '').toUpperCase();
  if (/^[A-Z0-9]{7}$/.test(code)) return { code, mark: url.searchParams.get('t') || '' };
  return /^\d{7}$/.test(url.searchParams.get('room') || '') ? { roomCode: url.searchParams.get('room') } : null;
}

const recentScans = new Map(); // supervisor id -> times
function tooMany(id, now = Date.now()) {
  const times = (recentScans.get(id) || []).filter((time) => time > now - 60_000);
  times.push(now);
  recentScans.set(id, times);
  return times.length > SCANS_PER_MINUTE;
}

const PROBLEMS = {
  NOT_A_PASS: [400, 'This is not a Perk Pass. Ask the player to open View My Profile in the Play4Perks menu and show their QR code.'],
  ROOM_CODE: [400, 'This is a game room’s code, not a player’s. Ask the player to open View My Profile in the menu and show their own QR code.'],
  OLD_PASS: [410, 'This code is no longer fresh. Ask the player to open View My Profile in the menu again and show the QR code on their screen, not a picture of it.'],
  TOO_MANY: [429, 'Too many scans in a short time. Please wait a minute.'],
};
const problem = (res, code) => res.status(PROBLEMS[code][0]).json({ success: false, code, message: PROBLEMS[code][1] });
const serverError = (res, action, error) => {
  console.error(`${action} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

const router = express.Router();

// The room players are added to, for the page and for the code that new players scan themselves.
router.get('/', requireSupervisorAuth, async (req, res) => {
  try {
    const [[room]] = await db.query('SELECT name, room_code FROM game_rooms WHERE id = ?', [requestRoomId(req)]);
    return res.json({ success: true, room: { name: room.name, roomCode: String(room.room_code) } });
  } catch (error) {
    return serverError(res, 'load scanner', error);
  }
});

router.post('/', requireSupervisorAuth, express.json({ limit: '2kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  try {
    if (tooMany(req.supervisorUser.id)) return problem(res, 'TOO_MANY');
    const scan = readScan(req.body?.text);
    if (!scan) return problem(res, 'NOT_A_PASS');
    if (scan.roomCode) return problem(res, 'ROOM_CODE');
    // Checked before looking the player up, so an old code says nothing about whether it exists.
    if (!isFreshMark(scan.code, scan.mark)) return problem(res, 'OLD_PASS');
    const [[pass]] = await db.query('SELECT phone, game_room_id FROM referral_codes WHERE code = ?', [scan.code]);
    if (!pass) return problem(res, 'NOT_A_PASS');

    const [[room]] = await db.query('SELECT name, room_code FROM game_rooms WHERE id = ?', [gameRoomId]);
    const before = await getApplication(pass.phone, gameRoomId);
    const joined = await joinGameRoom(pass.phone, { roomCode: room.room_code, playerMobileId: '', playerId: null }, Number(pass.game_room_id));
    if (joined.code === 'INVALID_GAME_ROOM') return res.status(409).json({ success: false, code: 'ROOM_FROZEN', message: 'This game room is closed for now, so no players can be added.' });
    if (joined.code === 'PHONE_BANNED') return res.status(409).json({ success: false, code: 'PHONE_BANNED', message: BANNED_STAFF });
    if (joined.code === 'NOT_FOUND') return problem(res, 'NOT_A_PASS');

    const player = await getApplication(pass.phone, gameRoomId);
    const result = joined.success ? 'added' : joined.code === 'ALREADY_MEMBER' ? 'member' : 'waiting';
    if (joined.success) {
      await writeAuditLog(req.supervisorUser, 'player_added_by_scan', 'customer', pass.phone, { gameRoom: room.name });
      // The player hears about it in the room whose pass they showed.
      await createNotification({
        recipientRole: 'customer', recipientId: pass.phone, gameRoomId: Number(pass.game_room_id),
        title: `You asked to join ${room.name}`, message: `The staff at ${room.name} scanned your Perk Pass. They will check your details and approve you.`,
        eventKey: `room-scan:${gameRoomId}:${pass.phone}:${Date.now()}`, actionUrl: '/customer/choose-room',
      });
    }
    return res.status(joined.success ? 201 : 200).json({
      success: true, result, turnedDownBefore: joined.success && before?.status === 'rejected',
      room: { name: room.name }, player: { name: player.name, phone: player.phone },
    });
  } catch (error) {
    return serverError(res, 'scan perk pass', error);
  }
});

module.exports = { router, passMark, isFreshMark, readScan, tooMany };

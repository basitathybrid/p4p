const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { validateFile } = require('./supportChat');
const { requestRoomId, toRoomId } = require('./gameRooms');
const { isMasterSupervisor } = require('./homeBanners');

// Each game room's own logo, chosen by that room's master account. Players see it beside the
// room's name when they choose a game room at sign-in. No logo means the usual picture.

const MAX_LOGO_BYTES = 1024 * 1024;
const LOGO_TYPES = new Set(['image/png', 'image/jpeg']);

const router = express.Router();

async function requireMaster(req, res, next) {
  try {
    if (await isMasterSupervisor(req.user.id, requestRoomId(req))) return next();
    return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: 'Only the master account can change the game room logo.' });
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

// game room id -> the version of its logo, for the rooms that have one.
async function logoVersions(roomIds) {
  if (!roomIds.length) return new Map();
  const [rows] = await db.query('SELECT game_room_id, version FROM game_room_logos WHERE game_room_id IN (?)', [roomIds]);
  return new Map(rows.map((row) => [Number(row.game_room_id), row.version]));
}

// The same rooms, each with `logo`: the version of its logo, or null when it has none.
// Logos are only decoration: if they cannot be read, players still get their rooms.
async function withLogos(rooms) {
  let versions = new Map();
  try {
    versions = await logoVersions(rooms.map((room) => room.gameRoomId));
  } catch (error) {
    console.error('load game room logos failed:', error);
  }
  return rooms.map((room) => ({ ...room, logo: versions.get(room.gameRoomId) || null }));
}

// ---------- Master account ----------

router.get('/manage', requireSupervisorAuth, requireMaster, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    return res.json({ success: true, gameRoomId, logo: (await logoVersions([gameRoomId])).get(gameRoomId) || null });
  } catch (error) {
    console.error('load game room logo failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the logo.' });
  }
});

router.put('/manage', requireSupervisorAuth, requireMaster,
  express.raw({ type: () => true, limit: MAX_LOGO_BYTES }),
  async (req, res) => {
    const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
    if (!LOGO_TYPES.has(type)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Upload a JPG or PNG image.' });
    }
    const problem = validateFile(type, req.body);
    if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
    const gameRoomId = requestRoomId(req);
    // A new version gives the new picture a new address, so no old copy is shown.
    const version = crypto.randomBytes(8).toString('hex');
    const updatedBy = String(req.user.name || req.user.username || 'Supervisor').slice(0, 120);
    try {
      await db.query(
        `INSERT INTO game_room_logos (game_room_id, image_type, image_data, version, updated_by) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE image_type = VALUES(image_type), image_data = VALUES(image_data), version = VALUES(version), updated_by = VALUES(updated_by)`,
        [gameRoomId, type, req.body, version, updatedBy],
      );
      await writeAuditLog(req.user, 'game_room_logo_changed', 'game_room', gameRoomId, { bytes: req.body.length });
      return res.json({ success: true, gameRoomId, logo: version });
    } catch (error) {
      console.error('save game room logo failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the logo.' });
    }
  });

router.delete('/manage', requireSupervisorAuth, requireMaster, async (req, res) => {
  const gameRoomId = requestRoomId(req);
  try {
    const [result] = await db.query('DELETE FROM game_room_logos WHERE game_room_id = ?', [gameRoomId]);
    if (result.affectedRows) await writeAuditLog(req.user, 'game_room_logo_removed', 'game_room', gameRoomId, {});
    return res.json({ success: true, gameRoomId, logo: null });
  } catch (error) {
    console.error('remove game room logo failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to remove the logo.' });
  }
});

// ---------- Everyone ----------

// Public: an <img> cannot send a login token, and a logo is meant to be seen.
router.get('/:roomId/image', async (req, res) => {
  try {
    const roomId = toRoomId(req.params.roomId);
    const [[row]] = roomId
      ? await db.query('SELECT image_type, image_data, version FROM game_room_logos WHERE game_room_id = ?', [roomId])
      : [[]];
    if (!row) return res.status(404).end();
    res.set('Content-Type', row.image_type);
    res.set('Cache-Control', req.query.v === row.version ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(row.image_data);
  } catch (error) {
    console.error('load game room logo image failed:', error);
    return res.status(500).end();
  }
});

module.exports = { router, withLogos, MAX_LOGO_BYTES };

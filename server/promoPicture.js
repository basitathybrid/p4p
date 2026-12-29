const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { validateFile } = require('./supportChat');
const { requestRoomId, toRoomId } = require('./gameRooms');
const { requireMaster } = require('./masterOnly');
const { requireFeature } = require('./roomFeatures');

// The picture behind a promo's alert box, one for each promo of a game room, chosen by its staff.
// Without one the box keeps its usual purple.

const MAX_PICTURE_BYTES = 1024 * 1024;
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg']);
// 'championship' is the picture of its prize: a PNG stands free, a JPG gets a frame.
const KINDS = ['first_players', 'happy_hour', 'login_bonus', 'championship'];

const router = express.Router();
const staffOnly = [requireSupervisorAuth, requireMaster, requireFeature('promos')];

// promo kind -> { room, version } of its picture, for the promos of this room that have one.
// Pictures are only decoration: if they cannot be read, the promos still show.
async function promoPictures(gameRoomId) {
  try {
    const [rows] = await db.query('SELECT kind, version FROM promo_pictures WHERE game_room_id = ?', [gameRoomId]);
    return Object.fromEntries(rows.map((row) => [row.kind, { room: gameRoomId, version: row.version }]));
  } catch (error) {
    console.error('load promo pictures failed:', error);
    return {};
  }
}

async function prizePicture(gameRoomId) {
  try {
    const [[row]] = await db.query("SELECT version, image_type FROM promo_pictures WHERE game_room_id = ? AND kind = 'championship'", [gameRoomId]);
    return row ? { room: gameRoomId, version: row.version, cutout: row.image_type === 'image/png' } : null;
  } catch (error) {
    console.error('load prize picture failed:', error);
    return null;
  }
}

function checkKind(req, res, next) {
  if (KINDS.includes(req.params.kind)) return next();
  return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This promo does not exist.' });
}

router.put('/:kind', staffOnly, checkKind, express.raw({ type: () => true, limit: MAX_PICTURE_BYTES }), async (req, res) => {
  const type = String(req.header('content-type') || '').toLowerCase().split(';')[0];
  const problem = PICTURE_TYPES.has(type) ? validateFile(type, req.body) : 'Upload a JPG or PNG image.';
  if (problem) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
  const gameRoomId = requestRoomId(req);
  const { kind } = req.params;
  // A new version gives the new picture a new address, so no old copy is shown.
  const version = crypto.randomBytes(8).toString('hex');
  const updatedBy = String(req.user.name || req.user.username || 'Supervisor').slice(0, 120);
  try {
    await db.query(
      `INSERT INTO promo_pictures (game_room_id, kind, image_type, image_data, version, updated_by) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE image_type = VALUES(image_type), image_data = VALUES(image_data), version = VALUES(version), updated_by = VALUES(updated_by)`,
      [gameRoomId, kind, type, req.body, version, updatedBy],
    );
    await writeAuditLog(req.user, 'promo_picture_changed', 'settings', kind, { bytes: req.body.length });
    return res.json({ success: true, picture: { room: gameRoomId, version } });
  } catch (error) {
    console.error('save promo picture failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the picture.' });
  }
});

router.delete('/:kind', staffOnly, checkKind, async (req, res) => {
  const { kind } = req.params;
  try {
    const [result] = await db.query('DELETE FROM promo_pictures WHERE game_room_id = ? AND kind = ?', [requestRoomId(req), kind]);
    if (result.affectedRows) await writeAuditLog(req.user, 'promo_picture_removed', 'settings', kind, {});
    return res.json({ success: true, picture: null });
  } catch (error) {
    console.error('remove promo picture failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to remove the picture.' });
  }
});

// Public: a page's picture cannot send a login token, and it is meant to be seen.
router.get('/:roomId/:kind/image', async (req, res) => {
  try {
    const roomId = toRoomId(req.params.roomId);
    const [[row]] = roomId
      ? await db.query('SELECT image_type, image_data, version FROM promo_pictures WHERE game_room_id = ? AND kind = ?', [roomId, req.params.kind])
      : [[]];
    if (!row) return res.status(404).end();
    res.set('Content-Type', row.image_type);
    res.set('Cache-Control', req.query.v === row.version ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(row.image_data);
  } catch (error) {
    console.error('load promo picture failed:', error);
    return res.status(500).end();
  }
});

module.exports = { router, promoPictures, prizePicture };

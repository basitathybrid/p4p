const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { requireAuth, requireSupervisorAuth } = require('./auth');
const { DEFAULT_GAME_ROOM_ID, requestRoomId, roomIdFromPayload } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');

// Features the platform owner (Damian's master account) can switch on or off for each game
// room. A room with no saved choice has the feature on, so Freeplay Kingz and every new
// room start with everything. Switching a feature off hides it and blocks it on the server;
// nothing is deleted, so switching it back on brings everything back as it was.
const FEATURES = [
  { key: 'daily_missions', label: 'Daily Missions', description: 'Missions players complete for reward points.' },
  { key: 'game_credit', label: 'Game Credit', description: 'Players trade their points for game credit.' },
  { key: 'birthday_freeplay', label: 'Birthday Freeplay', description: 'Birthday freeplay and the ID check that comes with it.' },
  { key: 'game_lounge', label: 'Game Lounge chat', description: 'The chat beside each game, and its reports.' },
  { key: 'community_feed', label: 'Community Feed', description: 'Posts, comments and likes between players and staff.' },
  { key: 'support_chat', label: 'Support Chat', description: 'Players and visitors chat with the staff.' },
  { key: 'welcome_month', label: 'Diamond Welcome Month', description: 'Every player shown as Diamond for a month.' },
];
const FEATURE_KEYS = new Set(FEATURES.map((feature) => feature.key));

const router = express.Router();

function assertFeature(key) {
  if (!FEATURE_KEYS.has(key)) throw new Error(`Unknown feature: ${key}`);
}

// SQL that is true when `key` is on for the room in `roomSql` (a column or placeholder).
// For timed jobs and uploads, which work on many players at once.
function featureOnSql(roomSql, key) {
  assertFeature(key);
  return `NOT EXISTS (SELECT 1 FROM game_room_features room_feature
    WHERE room_feature.game_room_id = ${roomSql} AND room_feature.feature_key = '${key}' AND room_feature.enabled = 0)`;
}

async function readFeatureRows(gameRoomId, conn) {
  const [rows] = await conn.query(
    'SELECT feature_key, enabled FROM game_room_features WHERE game_room_id = ?',
    [gameRoomId],
  );
  return rows;
}

async function roomFeatures(gameRoomId, conn = db) {
  // Through module.exports so tests that are not about features can leave them all on.
  const rows = await module.exports.readFeatureRows(gameRoomId, conn);
  const features = Object.fromEntries(FEATURES.map((feature) => [feature.key, true]));
  for (const row of rows || []) {
    if (FEATURE_KEYS.has(row.feature_key)) features[row.feature_key] = Boolean(Number(row.enabled));
  }
  return features;
}

async function isFeatureOn(gameRoomId, key, conn = db) {
  assertFeature(key);
  return (await roomFeatures(gameRoomId, conn))[key];
}

// The room of whoever is calling: from their sign-in when there is one (it runs before the
// route's own sign-in check), otherwise Freeplay Kingz, the room of the public home page.
function callerRoomId(req) {
  if (req.gameRoomId) return requestRoomId(req);
  const header = String(req.header('authorization') || '');
  if (!header.startsWith('Bearer ')) return DEFAULT_GAME_ROOM_ID;
  try {
    return roomIdFromPayload(jwt.verify(header.slice(7), process.env.JWT_SECRET));
  } catch {
    return DEFAULT_GAME_ROOM_ID;
  }
}

function requireFeature(key) {
  assertFeature(key);
  const { label } = FEATURES.find((feature) => feature.key === key);
  return async (req, res, next) => {
    try {
      if (await isFeatureOn(callerRoomId(req), key)) return next();
      return res.status(403).json({
        success: false,
        code: 'FEATURE_OFF',
        feature: key,
        message: `${label} is not available here.`,
      });
    } catch (error) {
      console.error(`check ${key} feature failed:`, error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load this page. Please try again.' });
    }
  };
}

async function isPlatformOwner(supervisorId) {
  const [[row]] = await db.query(
    'SELECT is_platform_owner FROM supervisors WHERE id = ? AND is_active = 1',
    [supervisorId],
  );
  return Boolean(Number(row?.is_platform_owner));
}

async function requirePlatformOwner(req, res, next) {
  try {
    if (await isPlatformOwner(req.user.id)) return next();
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Only the platform owner can change features.' });
  } catch (error) {
    console.error('check platform owner failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

// The features of the caller's own room, for showing or hiding menus and tiles. The public
// home page (no sign-in) gets Freeplay Kingz's.
router.get('/', async (req, res) => {
  try {
    const gameRoomId = callerRoomId(req);
    let platformOwner = false;
    const header = String(req.header('authorization') || '');
    if (header.startsWith('Bearer ')) {
      try {
        const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
        if (payload.role === 'supervisor') platformOwner = await isPlatformOwner(payload.id);
      } catch {
        // An expired sign-in still gets the room's features; the page sends them to log in.
      }
    }
    return res.json({ success: true, features: await roomFeatures(gameRoomId), platformOwner });
  } catch (error) {
    console.error('load features failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load features.' });
  }
});

// Every game room with its switches, for the platform owner.
router.get('/rooms', requireSupervisorAuth, requirePlatformOwner, async (req, res) => {
  try {
    const [rooms] = await db.query('SELECT id, room_code, name, is_active FROM game_rooms ORDER BY id');
    const result = [];
    for (const room of rooms) {
      result.push({
        id: room.id,
        roomCode: room.room_code,
        name: room.name,
        isActive: Boolean(Number(room.is_active)),
        features: await roomFeatures(room.id),
      });
    }
    return res.json({ success: true, catalog: FEATURES, rooms: result });
  } catch (error) {
    console.error('load room features failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the game rooms.' });
  }
});

router.put('/rooms/:roomId/:featureKey', requireSupervisorAuth, requirePlatformOwner, express.json({ limit: '1kb' }), async (req, res) => {
  const roomId = Number(req.params.roomId);
  const { featureKey } = req.params;
  const enabled = req.body?.enabled;
  if (!Number.isSafeInteger(roomId) || roomId < 1 || !FEATURE_KEYS.has(featureKey) || typeof enabled !== 'boolean') {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a game room, a feature and on or off.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[room]] = await conn.query('SELECT id, name FROM game_rooms WHERE id = ? FOR UPDATE', [roomId]);
    if (!room) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Game room not found.' });
    }
    // A running Welcome Month shows every player as Diamond; switching the feature off
    // underneath it would leave players stuck there, so it has to be stopped first.
    if (featureKey === 'welcome_month' && !enabled) {
      const [[welcome]] = await conn.query(
        'SELECT 1 AS running FROM tier_welcome_month WHERE game_room_id = ? AND enabled = 1 AND ends_at > UTC_TIMESTAMP()',
        [roomId],
      );
      if (welcome) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          code: 'WELCOME_MONTH_RUNNING',
          message: `A Diamond Welcome Month is running in ${room.name}. Stop it on the Diamond Welcome Month page first.`,
        });
      }
    }
    await conn.query(
      `INSERT INTO game_room_features (game_room_id, feature_key, enabled, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_by = VALUES(updated_by)`,
      [roomId, featureKey, enabled ? 1 : 0, req.user.id],
    );
    await writeAuditLog(req.user, enabled ? 'room_feature_on' : 'room_feature_off', 'game_room', roomId, {
      feature: featureKey,
      room: room.name,
    }, conn);
    await conn.commit();
    return res.json({ success: true, features: await roomFeatures(roomId) });
  } catch (error) {
    await conn.rollback();
    console.error('change room feature failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to change the feature.' });
  } finally {
    conn.release();
  }
});

module.exports = {
  router,
  FEATURES,
  featureOnSql,
  roomFeatures,
  readFeatureRows,
  isFeatureOn,
  requireFeature,
};

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { requireAuth, requireSupervisorAuth } = require('./auth');
const { DEFAULT_GAME_ROOM_ID, requestRoomId, roomIdFromPayload, findRoomByCode, ROOM_CODE_PATTERN } = require('./gameRooms');
const { writeAuditLog } = require('./auditLog');
const { createPasswordLink, listRooms } = require('./roomOwner');
const { readConfig: payfeKeys } = require('./payfeClient');
const { easternDateString } = require('./easternTime');

// Features the platform owner (Damian's master account) can switch on or off for each game
// room. A room with no saved choice has the feature on. In a new room, everything that gives
// players something (givesRewards) starts switched off (Damian, 2026-12-28). Switching a feature off hides it and blocks it on the server;
// nothing is deleted, so switching it back on brings everything back as it was.
const FEATURES = [
  { key: 'daily_missions', label: 'Daily Missions', description: 'Missions players complete for reward points.', givesRewards: true },
  { key: 'game_credit', label: 'Game Credit', description: 'Players trade their points for game credit.' },
  { key: 'game_accounts', label: 'Game Account Requests', description: 'Players ask the staff for an account in a game, from the banner on their home page.' },
  { key: 'weekend_away', label: 'Weekend away message', description: 'No game account and game credit requests from 10 PM to 10 AM on Fridays and Saturdays, US Eastern. Players see when they can ask again. Forms your team sends in the chat still work.', offAtFirst: true },
  { key: 'birthday_freeplay', label: 'Birthday Freeplay', description: 'Birthday freeplay and the ID check that comes with it.', givesRewards: true },
  { key: 'referrals', label: 'Refer a Friend', description: 'Players invite friends and get points when the friend signs up and deposits.', givesRewards: true },
  { key: 'promos', label: 'Promos', description: 'The first players bonus, the happy hour, the login bonus, the comment reward and the Referral Championship. Switching this off also ends a promo that is on.', givesRewards: true },
  { key: 'daily_spin', label: 'Daily Spin', description: 'A wheel players can turn once a day to win points.', givesRewards: true },
  { key: 'cashback', label: 'Cashback', description: 'Players earn a part of every deposit back, as points.', givesRewards: true },
  { key: 'game_lounge', label: 'Game Lounge chat', description: 'The chat beside each game, and its reports.' },
  { key: 'leaderboard', label: 'Leaderboard', description: 'Right after the Daily Spin: the players with the most points today, this week and of all time, with sound.', offAtFirst: true },
  { key: 'monthly_board', label: 'Monthly leaderboard', description: 'Once a month, when a player opens the app: the best three Contributors and the best three in Free Points of the month before. All six get points; you choose how many on the Monthly Leaderboard page. Only Freeplay Kingz has it.', offAtFirst: true, onlyRoom: DEFAULT_GAME_ROOM_ID },
  { key: 'group_chat', label: 'P4P Chat (group)', description: 'The chat box over the page, from the Chat button: the players of the game room talk with each other. P4P Support in it opens the chat with the staff.', offAtFirst: true },
  { key: 'community_feed', label: 'Community Feed', description: 'Posts, comments and likes between players and staff.' },
  { key: 'support_chat', label: 'Support Chat', description: 'Players and visitors chat with the staff.' },
  { key: 'disable_inactive', label: 'Disable after 30 days', description: 'A player without a load for 30 days keeps only the messenger and claiming points until they load again. Works where PayFe deposits count.' },
  // The next two are off until they are switched on, unlike the others.
  { key: 'live_chat', label: 'LiveChat for players', description: 'Players and visitors get the website’s LiveChat button, and see our own chat locked with “Coming soon”. Staff keep their chat page.', offAtFirst: true },
  { key: 'gorilla_show', label: 'Freeplay Kingz gorilla', description: 'The gorilla king jumps out of the game room logo when a player opens the room from the list, and breaks the glass. When a signed-in player opens the app, he leaps out of the banner and back into it; when the app was left open, again after 3 hours. A tap skips him. Only Freeplay Kingz has him.', offAtFirst: true, onlyRoom: DEFAULT_GAME_ROOM_ID },
  { key: 'diamond_show', label: 'Diamond unlocked show', description: 'The gorilla king on his throne fills the screen, one time, when a player of Freeplay Kingz becomes Diamond. It cannot be skipped. Only Freeplay Kingz has it.', onlyRoom: DEFAULT_GAME_ROOM_ID },
  // The owner, 2026-12-30: "these games should be put on fk only for now". Without `onlyRoom` every game room could have them.
  { key: 'free_games', label: 'Free points games', description: 'Knockout Kang, Gorilla Smash, Perk Pop, Stella’s Magic Rose, Candy Cartel and Ring Queenz on the Games page. Players win points in them, up to a weekly limit for their tier.', givesRewards: true, onlyRoom: DEFAULT_GAME_ROOM_ID },
  { key: 'welcome_month', label: 'Free Tier', description: 'Every player at least Silver, Gold or Diamond for some days or months, like Diamond Welcome Month.', givesRewards: true },
];
// `onlyRoom`: made for one game room (Damian's gorilla is for Freeplay Kingz only, 2026-12-30). It is never on in another.
const inRoom = (feature, gameRoomId) => !feature.onlyRoom || feature.onlyRoom === Number(gameRoomId);
const FEATURE_KEYS = new Set(FEATURES.map((feature) => feature.key));

const router = express.Router();

function assertFeature(key) {
  if (!FEATURE_KEYS.has(key)) throw new Error(`Unknown feature: ${key}`);
}

// SQL that is true when `key` is on for the room in `roomSql` (a column), and the room is not frozen.
// For timed jobs and uploads, which work on many players at once.
function featureOnSql(roomSql, key) {
  assertFeature(key);
  return `EXISTS (SELECT 1 FROM game_rooms open_room WHERE open_room.id = ${roomSql} AND open_room.is_active = 1)
    AND NOT EXISTS (SELECT 1 FROM game_room_features room_feature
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
  const features = Object.fromEntries(FEATURES.map((feature) => [feature.key, !feature.offAtFirst]));
  for (const row of rows || []) {
    if (FEATURE_KEYS.has(row.feature_key)) features[row.feature_key] = Boolean(Number(row.enabled));
  }
  for (const feature of FEATURES) if (!inRoom(feature, gameRoomId)) features[feature.key] = false;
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

// Several keys: one of them on is enough.
function requireFeature(key, ...others) {
  [key, ...others].forEach(assertFeature);
  const { label } = FEATURES.find((feature) => feature.key === key);
  return async (req, res, next) => {
    try {
      const features = await roomFeatures(callerRoomId(req));
      if ([key, ...others].some((one) => features[one])) return next();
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

// Never a basic user, whatever their number.
const isOwnerRequest = async (req) => req.user?.role === 'supervisor' && isPlatformOwner(req.user.id);

async function requirePlatformOwner(req, res, next) {
  try {
    if (await isOwnerRequest(req)) return next();
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Only a grandmaster can do this.' });
  } catch (error) {
    console.error('check platform owner failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

// While a game room uses LiveChat, our own chat is locked for its players and visitors; staff
// still read and answer what is there.
async function lockPlayerChat(req, res, next) {
  try {
    const token = String(req.header('authorization') || '').replace(/^Bearer /, '');
    try {
      if (['supervisor', 'basic'].includes(jwt.verify(token, process.env.JWT_SECRET).role)) return next();
    } catch {
      // Not signed in as staff: a visitor or a player.
    }
    if (!(await isFeatureOn(callerRoomId(req), 'live_chat'))) return next();
    return res.status(403).json({ success: false, code: 'CHAT_LOCKED', message: 'This chat is coming soon. Please use Live Chat.' });
  } catch (error) {
    console.error('check chat lock failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load this page. Please try again.' });
  }
}

// The features of the caller's own room, for showing or hiding menus and tiles. The public
// pages (no sign-in) get the room of the room link they came from (?room=<game room ID>),
// else Freeplay Kingz's.
router.get('/', async (req, res) => {
  try {
    const header = String(req.header('authorization') || '');
    const linkedRoom = !header.startsWith('Bearer ') && req.query.room ? await findRoomByCode(req.query.room) : null;
    const gameRoomId = linkedRoom?.id || callerRoomId(req);
    let platformOwner = false;
    let isStaff = false;
    if (header.startsWith('Bearer ')) {
      try {
        const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
        isStaff = ['supervisor', 'basic'].includes(payload.role);
        if (payload.role === 'supervisor') platformOwner = await isPlatformOwner(payload.id);
      } catch {
        // An expired sign-in still gets the room's features; the page sends them to log in.
      }
    }
    const features = await roomFeatures(gameRoomId);
    // Players only see Refer a Friend while the room's supervisors have it running; staff
    // always see their settings page.
    if (!isStaff && features.referrals) {
      const [[running]] = await db.query('SELECT enabled FROM referral_settings WHERE game_room_id = ?', [gameRoomId]);
      features.referrals = Boolean(Number(running?.enabled));
    }
    // Promos: only while one is on, so nobody opens an empty page. `promo_ended`: the home page
    // still says for a day that one has ended.
    if (!isStaff && features.promos) {
      // Loaded here, not at the top: promos.js uses this file too.
      features.promo_ended = await require('./promos').hasEndedPromo(db, gameRoomId);
      const [[running]] = await db.query('SELECT EXISTS (SELECT 1 FROM promo_settings WHERE game_room_id = ? AND enabled = 1) AS shown', [gameRoomId]);
      features.promos = Boolean(Number(running?.shown)) || await require('./championshipState').isContestShown(db, gameRoomId);
    }
    if (!isStaff && features.daily_spin) {
      const [[running]] = await db.query('SELECT enabled FROM daily_spin_settings WHERE game_room_id = ?', [gameRoomId]);
      features.daily_spin = Boolean(Number(running?.enabled));
    }
    // The same for Cashback, except that what players earned stays visible after it is switched off.
    if (!isStaff && features.cashback) {
      const [[running]] = await db.query(
        `SELECT EXISTS (SELECT 1 FROM cashback_settings WHERE game_room_id = ? AND enabled = 1)
             OR EXISTS (SELECT 1 FROM cashback_deposits WHERE game_room_id = ?) AS shown`,
        [gameRoomId, gameRoomId],
      );
      features.cashback = Boolean(Number(running?.shown));
    }
    return res.json({ success: true, features, platformOwner });
  } catch (error) {
    console.error('load features failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load features.' });
  }
});

// Every game room with its switches, for the platform owner.
router.get('/rooms', requireSupervisorAuth, requirePlatformOwner, async (req, res) => {
  try {
    const result = [];
    for (const room of await listRooms()) result.push({ ...room, features: await roomFeatures(room.id) });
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
  if (!inRoom(FEATURES.find((feature) => feature.key === featureKey), roomId)) {
    return res.status(400).json({ success: false, code: 'OTHER_ROOM_ONLY', message: 'This was made for another game room and cannot be switched on here.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[room]] = await conn.query('SELECT id, name FROM game_rooms WHERE id = ? FOR UPDATE', [roomId]);
    if (!room) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Game room not found.' });
    }
    // A planned free tier would still start, and a running one lifts every player; switching the feature off
    // underneath it would leave players stuck there, so it has to be stopped first.
    if (featureKey === 'welcome_month' && !enabled) {
      const [[welcome]] = await conn.query(
        'SELECT 1 AS running FROM tier_welcome_month WHERE game_room_id = ? AND (planned_starts_on IS NOT NULL OR (enabled = 1 AND ends_at > UTC_TIMESTAMP()))',
        [roomId],
      );
      if (welcome) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          code: 'WELCOME_MONTH_RUNNING',
          message: `A free tier is on or planned in ${room.name}. Stop it on the Tier Configuration page first.`,
        });
      }
    }
    await conn.query(
      `INSERT INTO game_room_features (game_room_id, feature_key, enabled, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_by = VALUES(updated_by)`,
      [roomId, featureKey, enabled ? 1 : 0, req.user.id],
    );
    if (featureKey === 'promos' && !enabled) {
      await conn.query('UPDATE feed_comment_rewards SET stopped_at = NOW(), stopped_by = ? WHERE game_room_id = ? AND stopped_at IS NULL', ['Promos switched off', roomId]);
    }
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

// ---------- New game rooms ----------

// The settings every new room starts with. The room's master supervisor can change them.
// The same as Freeplay Kingz's.
const NEW_ROOM_TIERS = [['Bronze', 0], ['Silver', 500], ['Gold', 1000], ['Diamond', 2000]];
const NEW_ROOM_POINTS_PER_DOLLAR = 100;
const NEW_ROOM_CREDIT_AMOUNTS = [5, 10, 20, 50];

function cleanField(value, maxLength) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text && text.length <= maxLength ? text : null;
}

// Validates a new room and its master account; returns the cleaned values or an error.
function readNewRoom(body) {
  const name = cleanField(body?.name, 120);
  const roomCode = String(body?.roomCode ?? '').replace(/\s+/g, '');
  const masterName = cleanField(body?.masterName, 255);
  const masterUsername = String(body?.masterUsername ?? '').trim();
  const masterEmail = String(body?.masterEmail ?? '').trim().toLowerCase();
  if (!name || name.length < 2) return { error: 'Enter the game room name (2 to 120 characters).' };
  if (!ROOM_CODE_PATTERN.test(roomCode)) return { error: 'The game room ID must be exactly 7 digits.' };
  if (!masterName) return { error: "Enter the full name of the room's master supervisor." };
  // A username of digits only could be mistaken for a player's phone number at sign-in.
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(masterUsername) || !/[A-Za-z]/.test(masterUsername)) {
    return { error: 'The username needs 3 to 100 letters, numbers, dots, dashes or underscores, with at least one letter.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(masterEmail) || masterEmail.length > 255) return { error: 'Enter a valid email address.' };
  return { name, roomCode, masterName, masterUsername, masterEmail };
}

// Creates the room with its master supervisor inside the caller's transaction. Returns the room and
// the secret of the password link, or { refused: [status, code, message] }. The room starts with
// standard settings and everything that gives players something switched off (givesRewards). Its
// deposits count from PayFe from today on, or nobody there would ever get points (Tap Kingz, 2026-12-30). The
// master chooses their own password with a private link; the owner can make a new link at any time,
// so nothing is lost when this one is. Also used when a gameroom's own request is approved.
async function createRoom(conn, user, room) {
  const [[codeTaken]] = await conn.query('SELECT id FROM game_rooms WHERE room_code = ? FOR UPDATE', [room.roomCode]);
  if (codeTaken) return { refused: [409, 'ROOM_CODE_TAKEN', 'Another game room already uses this game room ID.'] };
  // Staff sign in with a username or email, so it must not belong to anyone else.
  const [[loginTaken]] = await conn.query(
    `SELECT 1 AS taken FROM supervisors WHERE LOWER(username) IN (LOWER(?), LOWER(?)) OR LOWER(email) IN (LOWER(?), LOWER(?))
     UNION SELECT 1 FROM basic_users WHERE LOWER(username) IN (LOWER(?), LOWER(?)) OR LOWER(email) IN (LOWER(?), LOWER(?))
     LIMIT 1`,
    Array(4).fill([room.masterUsername, room.masterEmail]).flat(),
  );
  if (loginTaken) return { refused: [409, 'LOGIN_TAKEN', 'That username or email is already used by another staff account.'] };

  // Nobody knows this one: it only keeps the account closed until the link is used.
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 10);
  const [created] = await conn.query('INSERT INTO game_rooms (room_code, name) VALUES (?, ?)', [room.roomCode, room.name]);
  const gameRoomId = Number(created.insertId);
  for (const [tier, minimum] of NEW_ROOM_TIERS) {
    await conn.query('INSERT INTO tier_thresholds (game_room_id, tier_name, minimum_volume) VALUES (?, ?, ?)', [gameRoomId, tier, minimum]);
  }
  await conn.query(
    'INSERT INTO game_credit_settings (game_room_id, points_per_dollar, updated_by) VALUES (?, ?, ?)',
    [gameRoomId, NEW_ROOM_POINTS_PER_DOLLAR, 'New game room'],
  );
  for (const amount of NEW_ROOM_CREDIT_AMOUNTS) {
    await conn.query('INSERT INTO game_credit_options (game_room_id, amount_dollars, is_active) VALUES (?, ?, 1)', [gameRoomId, amount]);
  }
  await conn.query(
    "INSERT INTO site_settings (game_room_id, setting_key, setting_value, updated_by) VALUES (?, 'community_name', ?, ?)",
    [gameRoomId, room.name, 'New game room'],
  );
  for (const feature of FEATURES.filter((item) => item.givesRewards)) {
    await conn.query('INSERT INTO game_room_features (game_room_id, feature_key, enabled, updated_by) VALUES (?, ?, 0, ?)', [gameRoomId, feature.key, user.id]);
  }
  // Only where PayFe is connected: elsewhere the deposits still come from the CSV upload.
  const { apiKey, signingSecret } = payfeKeys();
  if (apiKey && signingSecret) {
    await conn.query(
      'INSERT INTO game_room_payfe_rewards (game_room_id, enabled, start_date, updated_by) VALUES (?, 1, ?, ?)',
      [gameRoomId, easternDateString(), 'New game room'],
    );
  }
  const [master] = await conn.query(
    `INSERT INTO supervisors (full_name, username, email, password_hash, is_master, is_platform_owner, game_room_id)
     VALUES (?, ?, ?, ?, 1, 0, ?)`,
    [room.masterName, room.masterUsername, room.masterEmail, passwordHash, gameRoomId],
  );
  const passwordToken = await createPasswordLink(conn, Number(master.insertId));
  await writeAuditLog(user, 'game_room_created', 'game_room', gameRoomId, {
    room: room.name, roomCode: room.roomCode, master: room.masterUsername,
  }, conn);
  return {
    room: {
      id: gameRoomId, roomCode: room.roomCode, name: room.name, isActive: true, frozenAt: null, deleteAfter: null, isHome: false,
      master: { name: room.masterName, username: room.masterUsername }, features: await roomFeatures(gameRoomId, conn),
    },
    passwordToken,
  };
}

// The platform owner adds a client's game room.
router.post('/rooms', requireSupervisorAuth, requirePlatformOwner, express.json({ limit: '4kb' }), async (req, res) => {
  const room = readNewRoom(req.body);
  if (room.error) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: room.error });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { refused, ...created } = await createRoom(conn, req.user, room);
    if (refused) {
      await conn.rollback();
      const [status, code, message] = refused;
      return res.status(status).json({ success: false, code, message });
    }
    await conn.commit();
    return res.status(201).json({ success: true, ...created });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('create game room failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to create the game room.' });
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
  isPlatformOwner,
  isOwnerRequest,
  requirePlatformOwner,
  readNewRoom,
  createRoom,
  requireFeature,
  lockPlayerChat,
};

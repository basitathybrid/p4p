// "Diamond status unlocked": the full-screen show (client DiamondShow.jsx) that a player of Freeplay
// Kingz sees one time, when they are Diamond for the first time: by their deposits, by a free tier
// such as the Diamond Welcome Month, or because staff set it. It counts as seen when it has played to
// its end, so a player who closes the app halfway gets it again.
const db = require('./db');
const { requestRoomId } = require('./gameRooms');
const { getSettings } = require('./cashbackService');
const { isFeatureOn } = require('./roomFeatures');

// What the show says, or null when there is nothing to show. `tier` is the tier the player sees.
async function diamondShowFor(phone, gameRoomId, tier, { freeDays = null, periodDays }) {
  if (tier !== 'Diamond' || !await isFeatureOn(gameRoomId, 'diamond_show')) return null;
  const [[seen]] = await db.query('SELECT 1 FROM diamond_shows WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
  if (seen) return null;
  const cashback = await isFeatureOn(gameRoomId, 'cashback') && await getSettings(db, gameRoomId);
  return {
    cashback: cashback && cashback.enabled ? cashback.rates.Diamond : null,
    birthday: await isFeatureOn(gameRoomId, 'birthday_freeplay'),
    days: freeDays || periodDays,
  };
}

async function markDiamondSeen(req, res) {
  try {
    await db.query('INSERT IGNORE INTO diamond_shows (game_room_id, phone, seen_at_utc) VALUES (?, ?, UTC_TIMESTAMP())', [requestRoomId(req), req.customerPhone]);
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('mark diamond show failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save this.' });
  }
}

module.exports = { diamondShowFor, markDiamondSeen };

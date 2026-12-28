// The player's Perk Pass (their profile page): the personal code inside its QR code. While Refer a
// Friend is on it is their invitation link; otherwise the QR code still names the player, but
// promises nobody a reward.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { isFeatureOn } = require('./roomFeatures');
const { getOrCreateCode, getSettings } = require('./referrals');

const router = express.Router();

router.get('/', requireCustomerAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const gameRoomId = requestRoomId(req);
    const [[[room]], settings, featureOn] = await Promise.all([
      db.query('SELECT room_code FROM game_rooms WHERE id = ?', [gameRoomId]),
      getSettings(db, gameRoomId),
      isFeatureOn(gameRoomId, 'referrals'),
    ]);
    const referrals = settings.enabled && featureOn;
    return res.json({ success: true, code: await getOrCreateCode(req.customerPhone, gameRoomId), roomCode: String(room.room_code), referrals, friendReward: referrals ? settings.friendReward : 0 });
  } catch (error) {
    console.error('load perk pass failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
});

module.exports = { router };

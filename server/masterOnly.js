// Promos, bonuses and the rules of rewards belong to the game room's master account (and the
// platform owner). Other supervisors see them, but the server refuses their changes. Daily work,
// like approving players, claims and referral rewards, stays with every supervisor. A master may hand
// any of it to a basic user of the room (staffAccess.js).
const homeBanners = require('./homeBanners');
const { requestRoomId } = require('./gameRooms');
const { mayManage } = require('./staffAccess');

const REFUSED = { success: false, code: 'MASTER_ONLY', message: 'View only. Only the master account can change this.' };

// Read from the database on every change, so taking master away works at once. Goes after the sign-in check.
async function requireMaster(req, res, next) {
  try {
    if (req.user?.role === 'basic' && mayManage(req.staffAccess, req.originalUrl)) return next();
    if (req.user?.role === 'supervisor' && await homeBanners.isMasterSupervisor(req.user.id, requestRoomId(req))) return next();
    return res.status(403).json(REFUSED);
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

module.exports = { requireMaster, REFUSED };

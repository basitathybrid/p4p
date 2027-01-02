const jwt = require('jsonwebtoken');
const gameRooms = require('./gameRooms');

const { mayManage, mayOpen } = require('./staffAccess');
const { recentlyMoved } = require('./movedPhones');
const { BANNED_LOGIN, isBanned } = require('./bans');
const disableRule = require('./disableRule');

const { roomIdFromPayload } = gameRooms;

const JWT_SECRET = process.env.JWT_SECRET;
const TOKEN_TTL = '7d';

function signToken(payload, role) {
  return jwt.sign({ ...payload, role }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function signCustomerToken(phone, gameRoomId) {
  return signToken({ phone, gameRoomId: roomIdFromPayload({ gameRoomId }) }, 'customer');
}

function signAnonymousSupportToken(sessionId, gameRoomId) {
  return jwt.sign({ sessionId, gameRoomId: roomIdFromPayload({ gameRoomId }), role: 'anonymous' }, JWT_SECRET, { expiresIn: '30d' });
}

function signSupervisorToken(user) {
  return signToken({
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    gameRoomId: roomIdFromPayload(user),
  }, 'supervisor');
}

function signBasicUserToken(user) {
  return signToken({
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    gameRoomId: roomIdFromPayload(user),
  }, 'basic');
}

const ROOM_FROZEN = { success: false, code: 'ROOM_FROZEN', message: gameRooms.FROZEN_MESSAGE };

// All a player can use in a room whose staff have not approved them yet: see that they are waiting,
// send their details, write to the staff, ask them for a game account, and go to their other game rooms. Everything
// else there stays closed.
const WAITING_PATHS = /^\/api\/(auth\/session|customer\/session|customer\/game-rooms|customer\/details|customer\/passkeys|features|updates|support|game-accounts\/me)(\/|$)/;
const mayUseWhileWaiting = (req) => WAITING_PATHS.test(String(req.originalUrl || '').split('?')[0].toLowerCase());

// All a player can use whose account is disabled after 30 days without a load (Damian, 2026-12-31): write
// to the staff, answer a form they send in the chat and see the game login they get (they may need it to load),
// with their phone's notifications, and go to their other game rooms. And claim the points they have (Damian and
// the owner, 2027-01-02: "messenger and claim points should be open"); the $25 and ID rules stay (bonusRules.js).
const DISABLED_PATHS = /^\/api\/(auth\/session|customer\/session|customer\/game-rooms|customer\/passkeys|features|updates|support|push|bonus\/me|game-credit\/me|game-accounts\/me\/(chat-forms|logins|requests\/\d+\/password))(\/|$)/;
const mayUseWhileDisabled = (req) => DISABLED_PATHS.test(String(req.originalUrl || '').split('?')[0].toLowerCase());

// All a messenger-only staff account (Damian's VAs, 2026-12-29) can use: the chat with its saved
// replies and phone notifications, and their own name, picture and password.
const MESSENGER_PATHS = /^\/api\/(support|features|updates|notifications|auth\/session|auth\/change-password|basic\/profile|basic\/profile-picture|basic\/push)(\/|$)/;
const mayUseWithMessengerOnly = (req) => MESSENGER_PATHS.test(String(req.originalUrl || '').split('?')[0].toLowerCase());

function requireAuth(requiredRole) {
  return (req, res, next) => {
    const authHeader = String(req.header('authorization') || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
      return res.status(401).json({ success: false, code: 'UNAUTHENTICATED', message: 'Login required.' });
    }

    try {
      const payload = jwt.verify(token, JWT_SECRET);

      if (requiredRole && !(Array.isArray(requiredRole) ? requiredRole : [requiredRole]).includes(payload.role)) {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied for this account role.' });
      }

      req.user = payload;
      req.gameRoomId = roomIdFromPayload(payload);
      req.customerPhone = payload.phone;
      req.supervisorUser = payload.role === 'supervisor' ? payload : null;
    } catch (error) {
      return res.status(401).json({ success: false, code: 'INVALID_TOKEN', message: 'Session expired, please log in again.' });
    }
    if (req.user.role === 'supervisor' || req.user.role === 'basic') {
      // A staff account the room's master switched off stops working at once, not when its
      // sign-in runs out.
      return gameRooms.isActiveStaff(req.user.role, req.user.id, req.gameRoomId).then(async (active) => {
        if (active) {
          req.isMessengerOnly = active === 'messenger';
          // A basic user for whom the room's master chose what they may open.
          req.staffAccess = Array.isArray(active) ? active : null;
          if (req.staffAccess && !mayOpen(req.staffAccess, req.originalUrl)) {
            return res.status(403).json({ success: false, code: 'NO_ACCESS', message: 'Your account has no access to this. Please ask your game room’s master.' });
          }
          if (!req.isMessengerOnly || mayUseWithMessengerOnly(req)) return next();
          return res.status(403).json({ success: false, code: 'MESSENGER_ONLY', message: 'Your account can only use the messenger.' });
        }
        if (await gameRooms.isRoomFrozen(req.gameRoomId)) return res.status(401).json(ROOM_FROZEN);
        return res.status(401).json({ success: false, code: 'ACCOUNT_OFF', message: 'This account is switched off. Please contact your master supervisor.' });
      }, (error) => {
        console.error('staff account check failed:', error);
        return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
      });
    }
    if (req.user.role === 'anonymous') {
      return gameRooms.isRoomFrozen(req.gameRoomId).then((frozen) => (frozen ? res.status(401).json(ROOM_FROZEN) : next()), (error) => {
        console.error('game room check failed:', error);
        return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to open the chat.' });
      });
    }
    if (req.user.role !== 'customer') return next();

    // A player's sign-in names one game room. Check on every request that they still belong to
    // it, so a sign-in kept from before (for a room that turned them down, or one they never joined)
    // opens nothing there.
    // An approved player's account may be disabled: thirty days without a load (disableRule.js).
    const standing = async () => {
      const member = await gameRooms.isActiveMember(req.customerPhone, req.gameRoomId);
      return { member, account: member === 'approved' ? await disableRule.accountOf(req.customerPhone, req.gameRoomId) : null };
    };
    return standing().then(async ({ member, account }) => {
      if (member) {
        req.isWaiting = member === 'pending_review';
        if (account?.disabled) {
          req.disabledAccount = account;
          if (mayUseWhileDisabled(req)) return next();
          return res.status(403).json({ success: false, code: 'ACCOUNT_DISABLED', message: 'Your account is disabled. Load to open it again.' });
        }
        if (!req.isWaiting || mayUseWhileWaiting(req)) return next();
        return res.status(403).json({ success: false, code: 'NOT_APPROVED', message: 'The staff must approve you in this game room first.' });
      }
      if (await gameRooms.isRoomFrozen(req.gameRoomId)) return res.status(401).json(ROOM_FROZEN);
      if (await isBanned(req.customerPhone)) return res.status(401).json({ success: false, code: 'PHONE_BANNED', message: BANNED_LOGIN });
      if (await recentlyMoved(req.customerPhone, { gameRoomId: req.gameRoomId })) return res.status(401).json({ success: false, code: 'NUMBER_CHANGED', message: 'Your phone number was changed. Log in with your new number and the same password.' });
      return res.status(401).json({ success: false, code: 'NOT_A_MEMBER', message: 'Please log in again.' });
    }, (error) => {
      console.error('membership check failed:', error);
      return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
    });
  };
}

function requireCustomerAuth(req, res, next) {
  return requireAuth('customer')(req, res, next);
}

function requireSupervisorAuth(req, res, next) {
  return requireAuth(['supervisor', 'basic'])(req, res, () => {
    if (req.user.role === 'supervisor') return next();
    // A basic user only where the room's master handed this work to them.
    if (!mayManage(req.staffAccess, req.originalUrl)) return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied for this account role.' });
    req.supervisorUser = req.user;
    return next();
  });
}

function requireBasicUserAuth(req, res, next) {
  return requireAuth('basic')(req, res, next);
}

// Basic users the room's master chose to approve new players. An account without a list of its own has all
// pages, but not this one.
function requireApproverAuth(req, res, next) {
  return requireBasicUserAuth(req, res, () => (req.staffAccess?.includes('approve_players')
    ? next()
    : res.status(403).json({ success: false, code: 'NO_ACCESS', message: 'Your account cannot approve players. Please ask your game room’s master.' })));
}

// Supervisors and staff (PayFe basic users). Use it only on routes that read: staff can
// look at configuration and approvals but never change them.
function requireStaffViewAuth(req, res, next) {
  return requireAuth()(req, res, () => {
    if (!['supervisor', 'basic'].includes(req.user.role)) {
      return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied for this account role.' });
    }
    return next();
  });
}

module.exports = {
  signCustomerToken,
  signAnonymousSupportToken,
  signSupervisorToken,
  signBasicUserToken,
  requireCustomerAuth,
  requireSupervisorAuth,
  requireBasicUserAuth,
  requireApproverAuth,
  requireStaffViewAuth,
  requireAuth,
};

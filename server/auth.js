const jwt = require('jsonwebtoken');
const { roomIdFromPayload } = require('./gameRooms');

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

function requireAuth(requiredRole) {
  return (req, res, next) => {
    const authHeader = String(req.header('authorization') || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
      return res.status(401).json({ success: false, code: 'UNAUTHENTICATED', message: 'Login required.' });
    }

    try {
      const payload = jwt.verify(token, JWT_SECRET);

      if (requiredRole && payload.role !== requiredRole) {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Access denied for this account role.' });
      }

      req.user = payload;
      req.gameRoomId = roomIdFromPayload(payload);
      req.customerPhone = payload.phone;
      req.supervisorUser = payload.role === 'supervisor' ? payload : null;
      return next();
    } catch (error) {
      return res.status(401).json({ success: false, code: 'INVALID_TOKEN', message: 'Session expired, please log in again.' });
    }
  };
}

function requireCustomerAuth(req, res, next) {
  return requireAuth('customer')(req, res, next);
}

function requireSupervisorAuth(req, res, next) {
  return requireAuth('supervisor')(req, res, next);
}

function requireBasicUserAuth(req, res, next) {
  return requireAuth('basic')(req, res, next);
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
  requireStaffViewAuth,
  requireAuth,
};

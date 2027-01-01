// Tells apps that are open that something in their game room changed, so they fetch it without a
// reload (client/src/live.js). Every change a supervisor or staff member saves moves the room's
// mark; the apps read the mark every half minute. Kept in memory: a restart moves every mark,
// which is right, because a restart usually brings a new version.
const express = require('express');
const { requireAuth } = require('./auth');
const { requestRoomId } = require('./gameRooms');
const { online } = require('./onlinePlayers');

const started = Date.now().toString(36);
const rooms = new Map();
let everywhere = 0;

// Saved many times a day and nothing players' pages show, or with its own way to arrive.
const QUIET = /^\/api\/(support|push|supervisor\/push|notifications|auth|updates|lounge|supervisor\/scan|[a-z-]+\/notifications)(\/|$)/;
// The platform owner changes these for any room, not only the one that is open.
const ALL_ROOMS = /^\/api\/(features|supervisor\/(game-rooms|feature-requests))(\/|$)/;

// Pure: which marks a finished request moves: 'all', a room's ID, or null.
function changedRoom({ method, url, status, role, gameRoomId }) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method) || status >= 400 || !['supervisor', 'basic'].includes(role)) return null;
  const path = String(url || '').split('?')[0].toLowerCase();
  if (QUIET.test(path)) return null;
  return ALL_ROOMS.test(path) ? 'all' : gameRoomId || null;
}

function moveMark(room) {
  if (room === 'all') everywhere += 1;
  else if (room) rooms.set(room, (rooms.get(room) || 0) + 1);
}

const markOf = (room) => `${started}.${everywhere}.${rooms.get(room) || 0}`;

function watchChanges(req, res, next) {
  res.on('finish', () => moveMark(changedRoom({
    method: req.method, url: req.originalUrl, status: res.statusCode, role: req.user?.role, gameRoomId: req.user ? requestRoomId(req) : null,
  })));
  next();
}

const router = express.Router();
router.get('/', requireAuth(), (req, res) => {
  if (req.user.role === 'customer') online.seen(req.user.phone, requestRoomId(req));
  res.set('Cache-Control', 'private, no-store');
  res.json({ success: true, mark: markOf(requestRoomId(req)) });
});

module.exports = { router, changedRoom, markOf, moveMark, watchChanges };

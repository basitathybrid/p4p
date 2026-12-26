const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { isMasterSupervisor } = require('./homeBanners');

// The order of the games on the players' Games page and home page, set by each game room's
// master account. The games themselves live in the website (client/src/data/popularGames.js);
// here is only a list of their names. A game missing from the list comes after the others.

const ORDER_KEY = 'games_order';
const MAX_GAMES = 20;
const GAME_ID = /^[a-z0-9-]{1,22}$/;

const router = express.Router();

function cleanOrder(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_GAMES) return null;
  if (!value.every((id) => typeof id === 'string' && GAME_ID.test(id)) || new Set(value).size !== value.length) return null;
  return value;
}

async function getOrder(conn, gameRoomId) {
  const [[row]] = await conn.query('SELECT setting_value FROM site_settings WHERE game_room_id = ? AND setting_key = ?', [gameRoomId, ORDER_KEY]);
  return cleanOrder(String(row?.setting_value || '').split(',')) || [];
}

async function requireMaster(req, res, next) {
  try {
    if (await isMasterSupervisor(req.user.id, requestRoomId(req))) return next();
    return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: 'Only the master account can arrange the games.' });
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

async function sendOrder(req, res) {
  try {
    return res.json({ success: true, order: await getOrder(db, requestRoomId(req)) });
  } catch (error) {
    console.error('load game order failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the games.' });
  }
}

router.get('/order', requireCustomerAuth, sendOrder);
router.get('/manage/order', requireSupervisorAuth, requireMaster, sendOrder);

router.put('/manage/order', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const order = cleanOrder(req.body?.order);
  if (!order) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'The list of games is not right. Refresh and try again.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await getOrder(conn, requestRoomId(req));
    await conn.query(
      `INSERT INTO site_settings (game_room_id, setting_key, setting_value, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [requestRoomId(req), ORDER_KEY, order.join(','), String(req.user.name || req.user.username || 'Supervisor').slice(0, 120)],
    );
    if (before.join() !== order.join()) await writeAuditLog(req.user, 'games_reordered', 'site_setting', null, { from: before, to: order }, conn);
    await conn.commit();
    return res.json({ success: true, order });
  } catch (error) {
    await conn.rollback();
    console.error('save game order failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the order.' });
  } finally {
    conn.release();
  }
});

module.exports = { router, cleanOrder, MAX_GAMES };

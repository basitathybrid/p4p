const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { mayActAsMaster } = require('./homeBanners');

// The orders of the games on the players' Games page and home page (the popular games, the free mini games
// and the "New game" banner), set by each game room's
// master account. The games themselves live in the website (client/src/data: popularGames.js, gameTiles.js, newGames.js);
// here is only a list of their names. A game missing from the list comes after the others.

const KEYS = { order: 'games_order', mini: 'mini_games_order', new: 'new_games_order' };
const MAX_GAMES = 20;
const GAME_ID = /^[a-z0-9-]{1,22}$/;

const router = express.Router();

function cleanOrder(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_GAMES) return null;
  if (!value.every((id) => typeof id === 'string' && GAME_ID.test(id)) || new Set(value).size !== value.length) return null;
  return value;
}

// { order, mini, new }: an empty list means the website's usual order.
async function getOrders(conn, gameRoomId) {
  const [rows] = await conn.query('SELECT setting_key, setting_value FROM site_settings WHERE game_room_id = ? AND setting_key IN (?)', [gameRoomId, Object.values(KEYS)]);
  const read = (key) => cleanOrder(String(rows.find((row) => row.setting_key === key)?.setting_value || '').split(',')) || [];
  return Object.fromEntries(Object.entries(KEYS).map(([list, key]) => [list, read(key)]));
}

async function requireMaster(req, res, next) {
  try {
    if (await mayActAsMaster(req)) return next();
    return res.status(403).json({ success: false, code: 'MASTER_ONLY', message: 'Only the master account can arrange the games.' });
  } catch (error) {
    console.error('check master account failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to check your account.' });
  }
}

async function sendOrder(req, res) {
  try {
    return res.json({ success: true, ...(await getOrders(db, requestRoomId(req))) });
  } catch (error) {
    console.error('load game order failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the games.' });
  }
}

router.get('/order', requireCustomerAuth, sendOrder);
router.get('/manage/order', requireSupervisorAuth, requireMaster, sendOrder);

router.put('/manage/order', requireSupervisorAuth, requireMaster, express.json({ limit: '2kb' }), async (req, res) => {
  const order = cleanOrder(req.body?.order);
  const list = req.body?.list ?? 'order'; // a page opened before the lists were three sends none
  if (!order || !Object.hasOwn(KEYS, list)) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'The list of games is not right. Refresh and try again.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = (await getOrders(conn, requestRoomId(req)))[list];
    await conn.query(
      `INSERT INTO site_settings (game_room_id, setting_key, setting_value, updated_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [requestRoomId(req), KEYS[list], order.join(','), String(req.user.name || req.user.username || 'Supervisor').slice(0, 120)],
    );
    if (before.join() !== order.join()) await writeAuditLog(req.user, 'games_reordered', 'site_setting', null, { ...(list !== 'order' && { list }), from: before, to: order }, conn);
    await conn.commit();
    return res.json({ success: true, list, order });
  } catch (error) {
    await conn.rollback();
    console.error('save game order failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save the order.' });
  } finally {
    conn.release();
  }
});

module.exports = { router, cleanOrder, MAX_GAMES };

// Players with one phone number in more than one game room, for the grandmaster, who merges them by hand
// (Damian, 2027-01-02: "we will manually merge"). Nobody new gets on this list (oneRoom.js), so it only gets
// shorter. The tier is the one they earned or were given, without the free month. It reads only; points are added and players deleted on Player Details, as always.
const express = require('express');
const db = require('./db');
const { requireSupervisorAuth } = require('./auth');
const { requirePlatformOwner } = require('./roomFeatures');
const { getPointsSummary, loadConfig } = require('./gameCredit');
const { earnedTierSql } = require('./tierWelcome');
const { LAST_LOAD_SQL } = require('./disableRule');

const AT_ONCE = 4; // the database has to serve the players meanwhile
const HERE = "status IN ('approved', 'pending_review') AND left_at IS NULL";

async function readDoubles(conn = db) {
  const [rows] = await conn.query(
    `SELECT a.phone, a.name, a.status, a.player_id, a.player_mobile_id, a.game_room_id, room.name AS room_name, ${earnedTierSql('u')} AS tier,
            DATE_FORMAT(${LAST_LOAD_SQL}, '%Y-%m-%dT%H:%i:%sZ') AS last_load
     FROM applications a
     JOIN (SELECT phone FROM applications WHERE ${HERE} GROUP BY phone HAVING COUNT(*) > 1) twice ON twice.phone = a.phone
     JOIN game_rooms room ON room.id = a.game_room_id
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.status IN ('approved', 'pending_review') AND a.left_at IS NULL
     ORDER BY a.name, a.phone, a.game_room_id`);
  const rates = new Map();
  for (const id of new Set(rows.map((row) => Number(row.game_room_id)))) rates.set(id, (await loadConfig(conn, id)).pointsPerDollar);
  const players = new Map();
  for (let start = 0; start < rows.length; start += AT_ONCE) {
    const part = rows.slice(start, start + AT_ONCE);
    const points = await Promise.all(part.map((row) => getPointsSummary(row.phone, Number(row.game_room_id), conn)));
    part.forEach((row, index) => {
      const roomId = Number(row.game_room_id);
      const { available, held } = points[index];
      if (!players.has(row.phone)) players.set(row.phone, { phone: row.phone, name: row.name, rooms: [] });
      players.get(row.phone).rooms.push({
        id: roomId, name: row.room_name, waiting: row.status !== 'approved', mobileId: row.player_mobile_id || '', playerId: row.player_id ? String(row.player_id) : '',
        points: available, held, worth: Math.round((available / rates.get(roomId)) * 100) / 100, tier: row.tier || 'Bronze', lastLoad: row.last_load,
      });
    });
  }
  return [...players.values()];
}

const router = express.Router();
router.use(requireSupervisorAuth, requirePlatformOwner, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.get('/', async (req, res) => {
  try {
    return res.json({ success: true, players: await readDoubles() });
  } catch (error) {
    console.error('load double accounts failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
});

module.exports = { router, readDoubles };

// Which players have the app open right now (the owner, 2027-01-01: "lets show online players as well in
// analytics"). Every open app reads its room's mark each half minute while it is on the screen
// (client/src/live.js), so a player who asked in the last 75 seconds is there. Only in memory: after a
// restart everybody is back within half a minute.
const db = require('./db');
const { shownTierSql } = require('./tierWelcome');

const AWAY_MS = 75 * 1000;
const SHOWN = 200;

function makeOnline() {
  const players = new Map();
  const clean = (now) => { for (const [key, player] of players) if (now - player.seenAt > AWAY_MS) players.delete(key); };
  let cleanedAt = 0;
  return {
    seen(phone, roomId, now = Date.now()) {
      if (!phone || !roomId) return;
      if (now - cleanedAt > AWAY_MS) { clean(now); cleanedAt = now; }
      const key = `${Number(roomId)}:${phone}`;
      const before = players.get(key);
      const since = before && now - before.seenAt <= AWAY_MS ? before.since : now;
      players.set(key, { phone: String(phone), roomId: Number(roomId), since, seenAt: now });
    },
    // The ones in these rooms, the longest there first.
    list(roomIds, now = Date.now()) {
      clean(now);
      return [...players.values()].filter((player) => roomIds.includes(player.roomId)).sort((a, b) => a.since - b.since);
    },
  };
}
const online = makeOnline();

// { online, players }: how many people (somebody in two rooms is one), and who, with their tier.
async function onlineNow(roomIds, { from = online, now = Date.now() } = {}) {
  const there = from.list(roomIds, now);
  if (!there.length) return { online: 0, players: [] };
  const [rows] = await db.query(
    `SELECT a.phone, a.game_room_id AS roomId, a.name, COALESCE(${shownTierSql('u')}, 'Bronze') AS tier
     FROM applications a LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     WHERE a.game_room_id IN (?) AND a.phone IN (?) AND a.left_at IS NULL`,
    [roomIds, there.map((player) => player.phone)],
  );
  const known = new Map(rows.map((row) => [`${row.roomId}:${row.phone}`, row]));
  const players = there.filter((player) => known.has(`${player.roomId}:${player.phone}`)).map((player) => {
    const { name, tier } = known.get(`${player.roomId}:${player.phone}`);
    return { phone: player.phone, roomId: player.roomId, name, tier, seconds: Math.floor((now - player.since) / 1000) };
  });
  return { online: new Set(players.map((player) => player.phone)).size, players: players.slice(0, SHOWN) };
}

module.exports = { AWAY_MS, makeOnline, online, onlineNow };

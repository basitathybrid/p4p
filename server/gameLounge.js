const express = require('express');
const { createHash } = require('crypto');
const db = require('./db');
const { shownTierSql } = require('./tierWelcome');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { requestRoomId } = require('./gameRooms');
const { MAX_LENGTH, cleanNickname, nicknameProblem, nicknameTaken } = require('./loungeNickname');

// Games that have a player lounge. Golden Dragon only for now.
const LOUNGE_GAMES = new Set(['golden-dragon']);
const MAX_MESSAGE_LENGTH = 300;
const MAX_REASON_LENGTH = 255;
const INITIAL_MESSAGE_COUNT = 50;
const POST_COOLDOWN_MS = 3000;
const ONLINE_WINDOW_MS = 60 * 1000;

const router = express.Router();
const lastPostAt = new Map();
const presence = new Map();

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

function senderKey(phone) {
  // Lets players mute someone without other players ever seeing that person's phone number.
  return createHash('sha256').update(`${process.env.JWT_SECRET || ''}:lounge:${phone}`).digest('hex').slice(0, 16);
}

function markOnline(game, phone) {
  if (!presence.has(game)) presence.set(game, new Map());
  const players = presence.get(game);
  const now = Date.now();
  players.set(phone, now);
  for (const [otherPhone, seenAt] of players) {
    if (now - seenAt > ONLINE_WINDOW_MS) players.delete(otherPhone);
  }
  return players.size;
}

function requireLoungeGame(req, res, next) {
  if (!LOUNGE_GAMES.has(req.params.game)) {
    return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This game has no lounge.' });
  }
  return next();
}

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Messages with the sender's nickname of today, so choosing one also covers older messages.
const MESSAGE_SELECT = `SELECT m.id, m.customer_phone, m.sender_name, m.sender_tier, m.body, m.created_at, n.lounge_nickname
  FROM lounge_messages m
  LEFT JOIN applications n ON n.phone = m.customer_phone AND n.game_room_id = m.game_room_id`;

function mapMessage(row, phone) {
  return {
    id: Number(row.id),
    senderName: row.lounge_nickname || row.sender_name,
    senderTier: row.sender_tier,
    senderKey: senderKey(row.customer_phone),
    own: row.customer_phone === phone,
    body: row.body,
    createdAt: row.created_at,
  };
}

// The player's membership in the room they are signed in to (a lounge block is per room).
async function getPlayer(phone, gameRoomId) {
  const [rows] = await db.query(
    `SELECT a.name, a.status, ${shownTierSql('u')} AS tier,
            b.customer_phone IS NOT NULL AS banned
     FROM applications a
     LEFT JOIN customer_usage u ON u.phone = a.phone AND u.game_room_id = a.game_room_id
     LEFT JOIN lounge_bans b ON b.customer_phone = a.phone AND b.game_room_id = a.game_room_id
     WHERE a.phone = ? AND a.game_room_id = ?`,
    [phone, gameRoomId],
  );
  return rows[0] || null;
}

function postBlockReason(player) {
  if (!player) return 'Your account could not be found.';
  if (player.status !== 'approved') return 'Your account must be approved before you can chat in the lounge.';
  if (Number(player.banned)) return 'You have been blocked from the lounge. Contact support if you think this is a mistake.';
  return null;
}

// ---------- Players ----------

// The player's own nickname, for the game room they are in. Empty: back to their real name.
async function sendNickname(req, res) {
  const [[row]] = await db.query(
    'SELECT name, status, lounge_nickname FROM applications WHERE phone = ? AND game_room_id = ?',
    [req.customerPhone, requestRoomId(req)],
  );
  if (row?.status !== 'approved') return res.status(403).json({ success: false, code: 'NOT_APPROVED', message: postBlockReason(row) });
  return res.json({ success: true, nickname: row.lounge_nickname || '', realName: row.name, maxLength: MAX_LENGTH });
}

router.get('/nickname', requireCustomerAuth, async (req, res) => {
  try {
    return await sendNickname(req, res);
  } catch (error) {
    console.error('load lounge nickname failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load your nickname.' });
  }
});

router.put('/nickname', requireCustomerAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const phone = req.customerPhone;
  const gameRoomId = requestRoomId(req);
  const nickname = cleanNickname(req.body?.nickname);
  const problem = nickname ? nicknameProblem(nickname) : null;
  if (typeof req.body?.nickname !== 'string' || problem) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem || 'Write a nickname.' });
  }
  const taken = () => res.status(409).json({ success: false, code: 'NICKNAME_TAKEN', message: 'This name is already used here. Please choose another one.' });
  try {
    if (nickname && await nicknameTaken(db, nickname, phone, gameRoomId)) return taken();
    await db.query(
      "UPDATE applications SET lounge_nickname = ? WHERE phone = ? AND game_room_id = ? AND status = 'approved'",
      [nickname || null, phone, gameRoomId],
    );
    return await sendNickname(req, res);
  } catch (error) {
    // Two players chose the same one at the same moment.
    if (error.code === 'ER_DUP_ENTRY') return taken();
    console.error('save lounge nickname failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to save your nickname.' });
  }
});

router.get('/games/:game/messages', requireCustomerAuth, requireLoungeGame, async (req, res) => {
  try {
    const { game } = req.params;
    const phone = req.customerPhone;
    const after = positiveId(req.query.after);
    const since = positiveId(req.query.since);

    // The lounge is the room's members talking: someone who has only asked to join (or was
    // turned down) does not get to read it.
    const player = await getPlayer(phone, requestRoomId(req));
    if (player?.status !== 'approved') {
      return res.status(403).json({ success: false, code: 'NOT_APPROVED', message: postBlockReason(player) });
    }

    const [rows] = after
      ? await db.query(
        `${MESSAGE_SELECT}
         WHERE m.game_room_id = ? AND m.game = ? AND m.id > ? AND m.deleted_at IS NULL ORDER BY m.id ASC LIMIT 200`,
        [requestRoomId(req), game, after],
      )
      : await db.query(
        `SELECT * FROM (
           ${MESSAGE_SELECT}
           WHERE m.game_room_id = ? AND m.game = ? AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT ?
         ) latest ORDER BY id ASC`,
        [requestRoomId(req), game, INITIAL_MESSAGE_COUNT],
      );

    let removedIds = [];
    if (since) {
      const [removedRows] = await db.query(
        'SELECT id FROM lounge_messages WHERE game_room_id = ? AND game = ? AND id >= ? AND deleted_at IS NOT NULL ORDER BY id DESC LIMIT 200',
        [requestRoomId(req), game, since],
      );
      removedIds = removedRows.map((row) => Number(row.id));
    }

    return res.json({
      success: true,
      messages: rows.map((row) => mapMessage(row, phone)),
      removedIds,
      online: markOnline(`${requestRoomId(req)}:${game}`, phone),
      postBlockedReason: postBlockReason(player),
    });
  } catch (error) {
    console.error('load lounge messages failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load the lounge.' });
  }
});

router.post('/games/:game/messages', requireCustomerAuth, requireLoungeGame, express.json({ limit: '8kb' }), async (req, res) => {
  try {
    const { game } = req.params;
    const phone = req.customerPhone;
    const body = String(req.body?.body || '').replace(/\s+/g, ' ').trim();

    if (!body) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Write a message first.' });
    if (body.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.` });
    }

    const player = await getPlayer(phone, requestRoomId(req));
    const blocked = postBlockReason(player);
    if (blocked) return res.status(403).json({ success: false, code: 'FORBIDDEN', message: blocked });

    // The "slow down" pause is per room: chatting in one room's lounge never holds up another's.
    const now = Date.now();
    const cooldownKey = `${requestRoomId(req)}:${phone}`;
    if (now - (lastPostAt.get(cooldownKey) || 0) < POST_COOLDOWN_MS) {
      return res.status(429).json({ success: false, code: 'TOO_FAST', message: 'Slow down a little before sending another message.' });
    }
    lastPostAt.set(cooldownKey, now);

    const [result] = await db.query(
      'INSERT INTO lounge_messages (game, customer_phone, sender_name, sender_tier, body, game_room_id) VALUES (?, ?, ?, ?, ?, ?)',
      [game, phone, player.name, player.tier, body, requestRoomId(req)],
    );
    const [rows] = await db.query(`${MESSAGE_SELECT} WHERE m.id = ?`, [result.insertId]);
    markOnline(`${requestRoomId(req)}:${game}`, phone);
    return res.status(201).json({ success: true, message: mapMessage(rows[0], phone) });
  } catch (error) {
    console.error('send lounge message failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your message.' });
  }
});

router.post('/messages/:id/report', requireCustomerAuth, express.json({ limit: '4kb' }), async (req, res) => {
  try {
    const messageId = positiveId(req.params.id);
    const phone = req.customerPhone;
    const reason = String(req.body?.reason || '').replace(/\s+/g, ' ').trim().slice(0, MAX_REASON_LENGTH) || null;
    if (!messageId) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid message.' });
    const reporter = await getPlayer(phone, requestRoomId(req));
    if (reporter?.status !== 'approved') {
      return res.status(403).json({ success: false, code: 'NOT_APPROVED', message: postBlockReason(reporter) });
    }

    const [rows] = await db.query(
      'SELECT customer_phone FROM lounge_messages WHERE id = ? AND game_room_id = ? AND deleted_at IS NULL',
      [messageId, requestRoomId(req)],
    );
    if (!rows[0]) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'That message is no longer available.' });
    if (rows[0].customer_phone === phone) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'You cannot report your own message.' });
    }

    await db.query(
      `INSERT INTO lounge_reports (message_id, reporter_phone, reason) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE reason = COALESCE(VALUES(reason), reason)`,
      [messageId, phone, reason],
    );
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('report lounge message failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to send your report.' });
  }
});

// ---------- Supervisors (act on reports only) ----------

router.get('/reports', requireSupervisorAuth, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT m.id, m.game, m.customer_phone, m.sender_name, m.body, m.created_at,
              MAX(sa.lounge_nickname) AS sender_nickname, COUNT(r.id) AS report_count, MAX(r.created_at) AS last_reported_at,
              GROUP_CONCAT(DISTINCT COALESCE(ra.name, r.reporter_phone) ORDER BY r.id SEPARATOR ', ') AS reporters,
              GROUP_CONCAT(r.reason ORDER BY r.id SEPARATOR '\n') AS reasons,
              b.customer_phone IS NOT NULL AS sender_banned
       FROM lounge_reports r
       JOIN lounge_messages m ON m.id = r.message_id
       LEFT JOIN applications sa ON sa.phone = m.customer_phone AND sa.game_room_id = m.game_room_id
       LEFT JOIN applications ra ON ra.phone = r.reporter_phone AND ra.game_room_id = m.game_room_id
       LEFT JOIN lounge_bans b ON b.customer_phone = m.customer_phone AND b.game_room_id = m.game_room_id
       WHERE m.game_room_id = ? AND r.status = 'open'
       GROUP BY m.id
       ORDER BY last_reported_at DESC
       LIMIT 200`,
      [requestRoomId(req)],
    );
    const [bans] = await db.query(
      `SELECT b.customer_phone, a.name, b.banned_by, b.created_at
       FROM lounge_bans b
       JOIN applications a ON a.phone = b.customer_phone AND a.game_room_id = b.game_room_id
       WHERE b.game_room_id = ?
       ORDER BY b.created_at DESC`,
      [requestRoomId(req)],
    );
    return res.json({
      success: true,
      reports: rows.map((row) => ({
        messageId: Number(row.id),
        game: row.game,
        senderName: row.sender_name,
        senderNickname: row.sender_nickname || null,
        senderPhone: row.customer_phone,
        senderBanned: Boolean(Number(row.sender_banned)),
        body: row.body,
        sentAt: row.created_at,
        reportCount: Number(row.report_count),
        lastReportedAt: row.last_reported_at,
        reporters: row.reporters || '',
        reasons: String(row.reasons || '').split('\n').filter(Boolean),
      })),
      bans: bans.map((row) => ({
        phone: row.customer_phone,
        name: row.name || row.customer_phone,
        bannedBy: row.banned_by,
        bannedAt: row.created_at,
      })),
    });
  } catch (error) {
    console.error('load lounge reports failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to load lounge reports.' });
  }
});

const REPORT_ACTIONS = new Set(['dismiss', 'remove', 'remove_and_block']);

router.post('/reports/:messageId/resolve', requireSupervisorAuth, express.json({ limit: '1kb' }), async (req, res) => {
  const messageId = positiveId(req.params.messageId);
  const action = String(req.body?.action || '');
  if (!messageId || !REPORT_ACTIONS.has(action)) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose dismiss, remove or remove and block.' });
  }

  const supervisorName = String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [messages] = await conn.query(
      'SELECT id, customer_phone, sender_name FROM lounge_messages WHERE id = ? AND game_room_id = ? FOR UPDATE',
      [messageId, requestRoomId(req)],
    );
    const message = messages[0];
    if (!message) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Message not found.' });
    }

    const [openReports] = await conn.query("SELECT COUNT(*) AS count FROM lounge_reports WHERE message_id = ? AND status = 'open'", [messageId]);
    if (!Number(openReports[0].count)) {
      await conn.rollback();
      return res.status(409).json({ success: false, code: 'ALREADY_RESOLVED', message: 'Another supervisor has already handled this report.' });
    }

    if (action !== 'dismiss') {
      await conn.query('UPDATE lounge_messages SET deleted_at = NOW(), deleted_by = ? WHERE id = ? AND deleted_at IS NULL', [supervisorName, messageId]);
    }
    if (action === 'remove_and_block') {
      await conn.query(
        'INSERT INTO lounge_bans (customer_phone, banned_by, game_room_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE customer_phone = customer_phone',
        [message.customer_phone, supervisorName, requestRoomId(req)],
      );
    }
    await conn.query(
      "UPDATE lounge_reports SET status = ?, resolved_at = NOW(), resolved_by = ? WHERE message_id = ? AND status = 'open'",
      [action === 'dismiss' ? 'dismissed' : 'actioned', supervisorName, messageId],
    );
    await writeAuditLog(req.user, `lounge_report_${action}`, 'lounge_message', String(messageId), {
      senderPhone: message.customer_phone,
      senderName: message.sender_name,
    }, conn);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('resolve lounge report failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to update the report.' });
  } finally {
    conn.release();
  }
});

router.delete('/bans/:phone', requireSupervisorAuth, async (req, res) => {
  try {
    const phone = String(req.params.phone || '');
    const [result] = await db.query(
      'DELETE FROM lounge_bans WHERE customer_phone = ? AND game_room_id = ?',
      [phone, requestRoomId(req)],
    );
    if (!result.affectedRows) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This player is not blocked.' });
    await writeAuditLog(req.user, 'lounge_block_lifted', 'customer', phone, {});
    return res.json({ success: true });
  } catch (error) {
    console.error('lift lounge block failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to lift the block.' });
  }
});

// A nickname that should not be seen: the player goes back to their real name.
router.delete('/nicknames/:phone', requireSupervisorAuth, async (req, res) => {
  const phone = String(req.params.phone || '');
  const gameRoomId = requestRoomId(req);
  try {
    const [[row]] = await db.query('SELECT lounge_nickname FROM applications WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    if (!row?.lounge_nickname) return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This player has no nickname.' });
    await db.query('UPDATE applications SET lounge_nickname = NULL WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    await writeAuditLog(req.user, 'lounge_nickname_removed', 'customer', phone, { nickname: row.lounge_nickname });
    return res.json({ success: true });
  } catch (error) {
    console.error('remove lounge nickname failed:', error);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Unable to remove the nickname.' });
  }
});

module.exports = { router, LOUNGE_GAMES };

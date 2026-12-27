// Cashback pages: what a player sees, the staff list of cashback to load, and the settings.
// The sums are in cashbackService.js.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { GAMES } = require('./gameCredit');
const { easternDateString, toEasternWallTime } = require('./easternTime');
const { COUNTED_DEPOSIT_SQL, getPeriodLengths, getPeriodDays, lengthAt } = require('./tierPeriod');
const { TIER_RANK } = require('./tierService');
const service = require('./cashbackService');

const LIST_LIMIT = 100;

const money = (value) => `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const actorName = (req) => String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
const nowWall = () => toEasternWallTime(new Date().toISOString());
const sum = (rows, key) => service.dollars(rows.reduce((total, row) => total + service.cents(row[key]), 0));

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

// One player's cashback: every deposit that earned some, and what is still to be loaded.
async function readPlayer(conn, phone, gameRoomId) {
  const deposits = (await service.readEarned(conn, gameRoomId, phone)).get(phone) || [];
  const [[{ paid }]] = await conn.query(
    'SELECT COALESCE(SUM(amount), 0) AS paid FROM cashback_payments WHERE phone = ? AND game_room_id = ? AND undone_at_utc IS NULL',
    [phone, gameRoomId],
  );
  return { paid: Number(paid), ...service.settle(deposits, paid) };
}

// Cashback that starts today also counts what players already deposited today. The supervisor who
// switches it on sees them all on the page, so there is no notification for each one.
async function countTodaysDeposits(conn, gameRoomId) {
  const [players] = await conn.query(
    `SELECT DISTINCT phone FROM transactions WHERE game_room_id = ? AND transaction_datetime >= ? AND ${COUNTED_DEPOSIT_SQL}`,
    [gameRoomId, `${easternDateString()} 00:00:00`],
  );
  for (const { phone } of players) {
    await conn.beginTransaction();
    await conn.query('SELECT phone FROM customer_usage WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, gameRoomId]);
    await service.refreshPlayerCashback(conn, phone, gameRoomId, { tell: false });
    await conn.commit();
  }
}

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const phone = req.customerPhone;
    const settings = await service.getSettings(db, gameRoomId);
    const player = await readPlayer(db, phone, gameRoomId);
    let current = null;
    if (settings.enabled) {
      const rules = await service.buildRules(db, gameRoomId, settings);
      const welcome = await service.getWelcomeWindow(db, gameRoomId);
      const [[usage]] = await db.query(
        `SELECT reward_tier, tier_override, DATE_FORMAT(period_from, '%Y-%m-%d %H:%i:%s') AS period_from, DATE_FORMAT(period_ends, '%Y-%m-%d') AS period_ends
         FROM customer_usage WHERE phone = ? AND game_room_id = ?`,
        [phone, gameRoomId],
      );
      // The tier on the player's own screens: a tier set by hand can only hold it down.
      const earned = usage?.reward_tier || 'Bronze';
      const shown = welcome?.active ? 'Diamond' : earned;
      const tier = usage?.tier_override && TIER_RANK[usage.tier_override] < TIER_RANK[shown] ? usage.tier_override : shown;
      const counting = nowWall() >= rules.from;
      // What they earned in the period they are in.
      const amount = usage?.period_from ? sum(player.deposits.filter((row) => row.at >= usage.period_from), 'cashback') : 0;
      current = {
        amount, tier, counting, endsOn: usage?.period_ends || null, days: lengthAt(await getPeriodLengths(db, gameRoomId), usage?.period_from || nowWall()), steps: rules.steps, limit: rules.limit,
        rateNow: rules.steps.find((step) => step.tier === tier).rate,
        limited: rules.limit !== null && amount >= rules.limit,
        startsOn: counting ? null : settings.startDate,
        // The first day of the player's current period, and Welcome Month while it is on.
        since: usage?.period_from?.slice(0, 10) || null, welcomeUntil: welcome?.active ? welcome.endsOn : null,
      };
    }
    const [[game]] = await db.query('SELECT game_name, game_username FROM cashback_games WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    return res.json({
      success: true, enabled: settings.enabled, current, due: player.due, takenBack: player.over,
      deposits: player.deposits.slice(-LIST_LIMIT).reverse(),
      game: game ? { name: game.game_name, username: game.game_username } : null,
      games: GAMES,
    });
  } catch (error) {
    return serverError(res, 'load cashback', error);
  }
});

// Where the player wants their cashback loaded.
router.put('/me/game', requireCustomerAuth, express.json({ limit: '2kb' }), async (req, res) => {
  const game = GAMES.find((name) => name === req.body?.game);
  const username = String(req.body?.username ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!game) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a game.' });
  if (!username || username.length > 100) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter your Mobile ID in that game.' });
  try {
    await db.query(
      `INSERT INTO cashback_games (phone, game_room_id, game_name, game_username) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE game_name = VALUES(game_name), game_username = VALUES(game_username)`,
      [req.customerPhone, requestRoomId(req), game, username],
    );
    return res.json({ success: true, game: { name: game, username } });
  } catch (error) {
    return serverError(res, 'save cashback game', error);
  }
});

// How many players have cashback to load, for the number on the menu.
router.get('/summary', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const [[row]] = await db.query(
      `SELECT COUNT(*) AS waiting FROM (
         SELECT d.phone, SUM(d.amount) AS earned FROM cashback_deposits d
         JOIN applications a ON a.phone = d.phone AND a.game_room_id = d.game_room_id AND a.status = 'approved'
         WHERE d.game_room_id = ? GROUP BY d.phone
       ) e LEFT JOIN (
         SELECT phone, SUM(amount) AS paid FROM cashback_payments WHERE game_room_id = ? AND undone_at_utc IS NULL GROUP BY phone
       ) p ON p.phone = e.phone
       WHERE e.earned > COALESCE(p.paid, 0)`,
      [gameRoomId, gameRoomId],
    );
    return res.json({ success: true, waiting: Number(row.waiting) });
  } catch (error) {
    return serverError(res, 'load cashback summary', error);
  }
});

// The staff page: who has cashback to load, what was loaded lately, and the settings.
router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await service.getSettings(db, gameRoomId);
    const welcome = await service.getWelcomeWindow(db, gameRoomId);
    const rules = await service.buildRules(db, gameRoomId, settings);
    const [earned, [people], [paidRows], [loaded]] = await Promise.all([
      service.readEarned(db, gameRoomId),
      db.query(
        `SELECT a.phone, a.name, g.game_name, g.game_username FROM applications a
         LEFT JOIN cashback_games g ON g.phone = a.phone AND g.game_room_id = a.game_room_id
         WHERE a.game_room_id = ? AND a.status = 'approved'`,
        [gameRoomId],
      ),
      db.query('SELECT phone, SUM(amount) AS paid FROM cashback_payments WHERE game_room_id = ? AND undone_at_utc IS NULL GROUP BY phone', [gameRoomId]),
      db.query(
        `SELECT p.id, p.phone, a.name, p.amount, p.game_name, p.game_username, p.paid_by, DATE_FORMAT(p.paid_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS paid_at
         FROM cashback_payments p JOIN applications a ON a.phone = p.phone AND a.game_room_id = p.game_room_id
         WHERE p.game_room_id = ? AND p.undone_at_utc IS NULL ORDER BY p.id DESC LIMIT ${LIST_LIMIT}`,
        [gameRoomId],
      ),
    ]);
    const paidBy = new Map(paidRows.map((row) => [row.phone, Number(row.paid)]));
    const players = [];
    for (const person of people) {
      const paid = paidBy.get(person.phone) || 0;
      const settled = service.settle(earned.get(person.phone) || [], paid);
      if (settled.due <= 0) continue;
      players.push({
        phone: person.phone, name: person.name, game: person.game_name || '', gameUsername: person.game_username || '',
        due: settled.due, paid, deposits: settled.deposits.filter((row) => row.due > 0),
      });
    }
    // Whoever has waited longest comes first.
    players.sort((a, b) => a.deposits[0].day.localeCompare(b.deposits[0].day) || b.due - a.due || a.name.localeCompare(b.name));
    return res.json({
      success: true, settings, today: easternDateString(), periodDays: await getPeriodDays(db, gameRoomId),
      minimums: Object.fromEntries(rules.steps.map((step) => [step.tier, step.minimum])),
      welcome: welcome?.active ? { endsOn: welcome.endsOn } : null,
      earnsFrom: settings.enabled ? settings.startDate : null,
      players, due: sum(players, 'due'),
      loaded: loaded.map((row) => ({
        id: Number(row.id), phone: row.phone, name: row.name, amount: Number(row.amount), paidAt: row.paid_at, paidBy: row.paid_by || '',
        game: row.game_name || '', gameUsername: row.game_username || '',
      })),
    });
  } catch (error) {
    return serverError(res, 'load cashback list', error);
  }
});

// The rates, for Tier Configuration.
router.get('/settings', requireSupervisorAuth, async (req, res) => {
  try {
    const { enabled, rates } = await service.getSettings(db, requestRoomId(req));
    return res.json({ success: true, enabled, rates });
  } catch (error) {
    return serverError(res, 'load cashback rates', error);
  }
});

router.put('/settings', requireSupervisorAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const before = await service.getSettings(conn, gameRoomId);
    const { settings, error: problem } = service.readSettings(req.body, before);
    if (problem) {
      await conn.rollback();
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: problem });
    }
    const values = [settings.enabled ? 1 : 0, ...service.TIERS.map((tier) => settings.rates[tier]), settings.monthlyLimit, settings.startDate, actorName(req)];
    await conn.query(
      `INSERT INTO cashback_settings (game_room_id, enabled, bronze_rate, silver_rate, gold_rate, diamond_rate, monthly_limit, start_date, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), bronze_rate = VALUES(bronze_rate), silver_rate = VALUES(silver_rate),
         gold_rate = VALUES(gold_rate), diamond_rate = VALUES(diamond_rate), monthly_limit = VALUES(monthly_limit),
         start_date = VALUES(start_date), updated_by = VALUES(updated_by)`,
      [gameRoomId, ...values],
    );
    delete before.updatedBy;
    await writeAuditLog(req.user, 'cashback_settings_updated', 'settings', 'cashback', { before, after: settings }, conn);
    await conn.commit();
    if (settings.enabled && settings.startDate === easternDateString()) await countTodaysDeposits(conn, gameRoomId);
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save cashback settings', error);
  } finally {
    conn.release();
  }
});

// Mark as loaded. The page sends what it showed: the amount, and all that was loaded before it.
// A deposit since then stays on the list; a refund, or someone else marking it first, is noticed.
router.post('/payments', requireSupervisorAuth, express.json({ limit: '2kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const phone = String(req.body?.phone || '');
  const amount = req.body?.amount;
  const paidBefore = req.body?.paid;
  if (typeof amount !== 'number' || !(amount > 0) || typeof paidBefore !== 'number') {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Refresh the page and try again.' });
  }
  const conn = await db.getConnection();
  const refuse = async (status, code, message) => {
    await conn.rollback();
    return res.status(status).json({ success: false, code, message });
  };
  try {
    await conn.beginTransaction();
    // One payment at a time per player, and never while their deposits are being updated.
    await conn.query('SELECT phone FROM customer_usage WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, gameRoomId]);
    const [[person]] = await conn.query(
      `SELECT a.name, g.game_name, g.game_username FROM applications a
       LEFT JOIN cashback_games g ON g.phone = a.phone AND g.game_room_id = a.game_room_id
       WHERE a.phone = ? AND a.game_room_id = ? AND a.status = 'approved'`,
      [phone, gameRoomId],
    );
    if (!person) return await refuse(404, 'NOT_FOUND', 'This player was not found.');
    const player = await readPlayer(conn, phone, gameRoomId);
    if (service.cents(player.paid) !== service.cents(paidBefore)) return await refuse(409, 'ALREADY_PAID', 'Someone else just changed this. The list is up to date now.');
    if (service.cents(player.due) < service.cents(amount)) {
      return await refuse(409, 'AMOUNT_CHANGED', player.due > 0 ? `A deposit was refunded. The amount is now ${money(player.due)}.` : 'A deposit was refunded. There is nothing to load any more.');
    }
    const [added] = await conn.query(
      `INSERT INTO cashback_payments (game_room_id, phone, amount, game_name, game_username, paid_by, paid_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [gameRoomId, phone, service.dollars(service.cents(amount)), person.game_name || null, person.game_username || null, actorName(req)],
    );
    await writeAuditLog(req.user, 'cashback_paid', 'customer', phone, { amount, game: person.game_name || '' }, conn);
    await createNotification({
      connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, type: 'success',
      title: 'Your cashback is here 🎉',
      message: `${money(amount)} cashback was loaded into ${person.game_name || 'your game account'}.`,
      eventKey: `cashback:payment:${added.insertId}`, actionUrl: '/customer/cashback',
    });
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'mark cashback as loaded', error);
  } finally {
    conn.release();
  }
});

// For a payment marked by mistake. The row stays, with who undid it.
router.post('/payments/:id/undo', requireSupervisorAuth, async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const id = Number(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[payment]] = Number.isSafeInteger(id) && id > 0
      ? await conn.query('SELECT phone, amount FROM cashback_payments WHERE id = ? AND game_room_id = ? AND undone_at_utc IS NULL FOR UPDATE', [id, gameRoomId])
      : [[]];
    if (!payment) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This payment was not found, or was already undone.' });
    }
    await conn.query('UPDATE cashback_payments SET undone_at_utc = UTC_TIMESTAMP(), undone_by = ? WHERE id = ?', [actorName(req), id]);
    // The player's "it was loaded" message is no longer true.
    await conn.query("DELETE FROM notifications WHERE event_key = ? AND recipient_role = 'customer' AND recipient_id = ?", [`cashback:payment:${id}`, payment.phone]);
    await writeAuditLog(req.user, 'cashback_payment_undone', 'customer', payment.phone, { amount: Number(payment.amount) }, conn);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'undo cashback payment', error);
  } finally {
    conn.release();
  }
});

module.exports = { router };

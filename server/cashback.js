// Cashback pages: what a player sees, the staff payout list, and the settings. The sums are in
// cashbackService.js.
const express = require('express');
const db = require('./db');
const { requireCustomerAuth, requireSupervisorAuth } = require('./auth');
const { writeAuditLog } = require('./auditLog');
const { createNotification, notifySupervisors } = require('./notificationService');
const { requestRoomId } = require('./gameRooms');
const { isFeatureOn } = require('./roomFeatures');
const { GAMES } = require('./gameCredit');
const { easternDateString, toEasternWallTime } = require('./easternTime');
const { monthKey, addMonths, monthName, welcomeCounts } = require('./tierMonth');
const service = require('./cashbackService');

const JOB_MINUTES = 1;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const money = (value) => `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const actorName = (req) => String(req.user.name || req.user.username || 'Supervisor').slice(0, 255);
const nowWall = () => toEasternWallTime(new Date().toISOString());

const PAYMENT_COLUMNS = `id, phone, month, amount, game_name, game_username, paid_by, DATE_FORMAT(paid_at_utc, '%Y-%m-%dT%H:%i:%sZ') AS paid_at`;
const readPayment = (row) => ({
  id: Number(row.id), amount: Number(row.amount), paidAt: row.paid_at, paidBy: row.paid_by || '',
  game: row.game_name || '', gameUsername: row.game_username || '',
});

// ---------- The end of the month ----------

async function closeRoomMonths(gameRoomId, options) {
  const conn = await db.getConnection();
  try {
    const closed = await service.closeMonths(conn, gameRoomId, options);
    if (closed.length && await isFeatureOn(gameRoomId, 'cashback', conn)) {
      for (const { month, players, amount } of closed) {
        if (!players) continue;
        await notifySupervisors({
          connection: conn, gameRoomId,
          title: `${monthName(month)} cashback is ready`,
          message: `${players} player${players === 1 ? ' is' : 's are'} owed ${money(amount)} in total.`,
          eventKey: `cashback:${month}:ready`,
          actionUrl: '/supervisor/cashback',
          metadata: { kind: 'cashback', actionLabel: 'Open payouts' },
        });
      }
    }
    return closed;
  } finally {
    conn.release();
  }
}

async function closeAllMonths(options) {
  const [rooms] = await db.query('SELECT game_room_id FROM cashback_settings WHERE enabled = 1');
  for (const room of rooms) {
    // One room's problem must not hold up the others; the next run tries again.
    await closeRoomMonths(Number(room.game_room_id), options)
      .catch((error) => console.error(`cashback month end failed for room ${room.game_room_id}:`, error));
  }
}

function startCashbackJobs() {
  const run = () => closeAllMonths().catch((error) => console.error('cashback job failed:', error));
  run();
  setInterval(run, JOB_MINUTES * 60 * 1000).unref();
}

// ---------- Routes ----------

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const serverError = (res, what, error) => {
  console.error(`${what} failed:`, error);
  return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
};

// One player's finished months and what is still owed for each.
async function readPlayerMonths(conn, phone, gameRoomId) {
  const [months] = await conn.query('SELECT month, deposits, amount FROM cashback_months WHERE phone = ? AND game_room_id = ? ORDER BY month DESC', [phone, gameRoomId]);
  const [payments] = await conn.query(
    `SELECT ${PAYMENT_COLUMNS} FROM cashback_payments WHERE phone = ? AND game_room_id = ? AND undone_at_utc IS NULL ORDER BY id`,
    [phone, gameRoomId],
  );
  const settled = service.settle(months, payments);
  return {
    over: settled.over,
    months: months.map((row) => {
      const last = payments.filter((payment) => payment.month === row.month).at(-1);
      return { month: row.month, deposits: Number(row.deposits), amount: Number(row.amount), ...settled.byMonth.get(row.month), lastPayment: last ? readPayment(last) : null };
    }),
  };
}

router.get('/me', requireCustomerAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const phone = req.customerPhone;
    const settings = await service.getSettings(db, gameRoomId);
    const history = await readPlayerMonths(db, phone, gameRoomId);
    const month = monthKey();
    let current = null;
    if (settings.enabled) {
      const rules = await service.buildRules(db, gameRoomId, settings);
      const deposits = (await service.readDeposits(db, gameRoomId, { fromMonth: month, toMonth: month, phone })).get(phone)?.get(month) || [];
      const result = service.workOut(deposits, rules);
      const tier = service.tierOf(result.deposits, rules);
      const counting = service.countsAt(nowWall(), rules);
      const welcome = await service.getWelcomeWindow(db, gameRoomId);
      const keeping = welcomeCounts(welcome, month) && !welcome.active;
      const [[usage]] = keeping ? await db.query('SELECT welcome_volume FROM customer_usage WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]) : [[]];
      const welcomeTier = service.tierOf(usage?.welcome_volume || 0, rules);
      current = {
        month, ...result, tier, counting,
        // The tier the player still has from Welcome Month, when this month's deposits alone are below it.
        keptTier: service.TIERS.indexOf(welcomeTier) > service.TIERS.indexOf(tier) ? welcomeTier : null,
        rateNow: rules.steps.find((step) => step.tier === tier).rate,
        limit: rules.limit,
        startsOn: counting ? null : service.firstEarningDay(settings, welcome),
      };
    }
    const [[game]] = await db.query('SELECT game_name, game_username FROM cashback_games WHERE phone = ? AND game_room_id = ?', [phone, gameRoomId]);
    return res.json({
      success: true, enabled: settings.enabled, current,
      months: history.months.map(({ lastPayment, ...row }) => ({ ...row, paidAt: lastPayment?.paidAt || null, game: lastPayment?.game || '' })),
      takenBack: history.over,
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
  if (!username || username.length > 100) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter your username in that game.' });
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

// The staff list for one month: a finished month to pay, or the one in progress to look at.
router.get('/manage', requireSupervisorAuth, async (req, res) => {
  try {
    const gameRoomId = requestRoomId(req);
    const settings = await service.getSettings(db, gameRoomId);
    const welcome = await service.getWelcomeWindow(db, gameRoomId);
    const [[closed], [people], [earnedRows], [paymentRows]] = await Promise.all([
      db.query('SELECT month, rules FROM cashback_closed_months WHERE game_room_id = ? ORDER BY month DESC', [gameRoomId]),
      db.query(
        `SELECT a.phone, a.name, g.game_name, g.game_username FROM applications a
         LEFT JOIN cashback_games g ON g.phone = a.phone AND g.game_room_id = a.game_room_id
         WHERE a.game_room_id = ? AND a.status = 'approved'`,
        [gameRoomId],
      ),
      db.query('SELECT phone, month, deposits, amount FROM cashback_months WHERE game_room_id = ?', [gameRoomId]),
      db.query(`SELECT ${PAYMENT_COLUMNS} FROM cashback_payments WHERE game_room_id = ? AND undone_at_utc IS NULL ORDER BY id`, [gameRoomId]),
    ]);
    const byPhone = (rows) => rows.reduce((map, row) => map.set(row.phone, [...(map.get(row.phone) || []), row]), new Map());
    const earned = byPhone(earnedRows);
    const payments = byPhone(paymentRows);

    const lists = new Map(closed.map((row) => [row.month, []]));
    for (const person of people) {
      const theirs = earned.get(person.phone) || [];
      const paid = payments.get(person.phone) || [];
      const settled = service.settle(theirs, paid);
      for (const row of theirs) {
        lists.get(row.month)?.push({
          phone: person.phone, name: person.name, deposits: Number(row.deposits), amount: Number(row.amount), ...settled.byMonth.get(row.month),
          game: person.game_name || '', gameUsername: person.game_username || '',
          payments: paid.filter((payment) => payment.month === row.month).map(readPayment),
        });
      }
    }
    const total = (rows, key) => rows.reduce((sum, row) => sum + service.cents(row[key]), 0) / 100;
    const months = closed.map((row) => ({ month: row.month, closed: true, due: total(lists.get(row.month), 'due') }));

    const currentMonth = monthKey();
    const rules = settings.enabled ? await service.buildRules(db, gameRoomId, settings) : null;
    if (rules) months.unshift({ month: currentMonth, closed: false, due: 0 });

    // Open on the oldest month with someone still to pay, else the newest.
    const asked = MONTH_PATTERN.test(String(req.query.month || '')) && months.find((row) => row.month === req.query.month);
    const selected = asked || months.filter((row) => row.due > 0).at(-1) || months[0] || null;
    let players = [];
    if (selected?.closed) {
      const locked = service.parseRules(closed.find((row) => row.month === selected.month).rules);
      players = lists.get(selected.month).map((row) => ({ ...row, tier: service.tierOf(row.deposits, locked) }));
    } else if (selected) {
      const deposits = await service.readDeposits(db, gameRoomId, { fromMonth: currentMonth, toMonth: currentMonth });
      for (const person of people) {
        const result = service.workOut(deposits.get(person.phone)?.get(currentMonth) || [], rules);
        if (result.amount > 0) {
          players.push({
            phone: person.phone, name: person.name, deposits: result.deposits, amount: result.amount, paid: 0, due: 0,
            game: person.game_name || '', gameUsername: person.game_username || '', payments: [], tier: service.tierOf(result.deposits, rules),
          });
        }
      }
    }
    players.sort((a, b) => (b.due > 0) - (a.due > 0) || b.amount - a.amount || a.name.localeCompare(b.name));

    const { steps } = rules || await service.buildRules(db, gameRoomId, settings);
    return res.json({
      success: true, settings, today: easternDateString(),
      minimums: Object.fromEntries(steps.map((step) => [step.tier, step.minimum])),
      welcome: welcome?.active ? { endsOn: welcome.endsOn } : null,
      earnsFrom: settings.enabled ? service.firstEarningDay(settings, welcome) : null,
      nextMonth: `${addMonths(currentMonth, 1)}-01`,
      months, selected, players,
      totals: { amount: total(players, 'amount'), due: total(players, 'due'), paid: total(players, 'paid') },
    });
  } catch (error) {
    return serverError(res, 'load cashback payouts', error);
  }
});

router.put('/settings', requireSupervisorAuth, express.json({ limit: '4kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  try {
    // Months that already ended are locked in with the old rates before anything changes.
    await closeRoomMonths(gameRoomId);
  } catch (error) {
    return serverError(res, 'close cashback months', error);
  }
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
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'save cashback settings', error);
  } finally {
    conn.release();
  }
});

// Mark as paid. The page sends the amount it showed, so a refund since then is noticed.
router.post('/payments', requireSupervisorAuth, express.json({ limit: '2kb' }), async (req, res) => {
  const gameRoomId = requestRoomId(req);
  const phone = String(req.body?.phone || '');
  const month = String(req.body?.month || '');
  const conn = await db.getConnection();
  const refuse = async (status, code, message) => {
    await conn.rollback();
    return res.status(status).json({ success: false, code, message });
  };
  try {
    await conn.beginTransaction();
    // One payment at a time per player, and never while their deposits are being updated.
    await conn.query('SELECT phone FROM customer_usage WHERE phone = ? AND game_room_id = ? FOR UPDATE', [phone, gameRoomId]);
    const [[player]] = await conn.query(
      `SELECT a.name, g.game_name, g.game_username FROM applications a
       LEFT JOIN cashback_games g ON g.phone = a.phone AND g.game_room_id = a.game_room_id
       WHERE a.phone = ? AND a.game_room_id = ? AND a.status = 'approved'`,
      [phone, gameRoomId],
    );
    const row = player && (await readPlayerMonths(conn, phone, gameRoomId)).months.find((item) => item.month === month);
    if (!row) return await refuse(404, 'NOT_FOUND', 'No cashback was found for this player and month.');
    if (row.due <= 0) return await refuse(409, 'ALREADY_PAID', 'This was already marked as paid.');
    if (service.cents(row.due) !== service.cents(req.body?.amount)) {
      return await refuse(409, 'AMOUNT_CHANGED', `The amount is now ${money(row.due)}. Check it and mark it as paid again.`);
    }
    const [added] = await conn.query(
      `INSERT INTO cashback_payments (game_room_id, phone, month, amount, game_name, game_username, paid_by, paid_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [gameRoomId, phone, month, row.due, player.game_name || null, player.game_username || null, actorName(req)],
    );
    await writeAuditLog(req.user, 'cashback_paid', 'customer', phone, { month, amount: row.due, game: player.game_name || '' }, conn);
    await createNotification({
      connection: conn, gameRoomId, recipientRole: 'customer', recipientId: phone, type: 'success',
      title: 'Your cashback is here 🎉',
      message: `Your ${monthName(month)} cashback of ${money(row.due)} was loaded into ${player.game_name || 'your game account'}.`,
      eventKey: `cashback:payment:${added.insertId}`, actionUrl: '/customer/cashback',
    });
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'mark cashback as paid', error);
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
      ? await conn.query('SELECT phone, month, amount FROM cashback_payments WHERE id = ? AND game_room_id = ? AND undone_at_utc IS NULL FOR UPDATE', [id, gameRoomId])
      : [[]];
    if (!payment) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'This payment was not found, or was already undone.' });
    }
    await conn.query('UPDATE cashback_payments SET undone_at_utc = UTC_TIMESTAMP(), undone_by = ? WHERE id = ?', [actorName(req), id]);
    // The player's "it was loaded" message is no longer true.
    await conn.query("DELETE FROM notifications WHERE event_key = ? AND recipient_role = 'customer' AND recipient_id = ?", [`cashback:payment:${id}`, payment.phone]);
    await writeAuditLog(req.user, 'cashback_payment_undone', 'customer', payment.phone, { month: payment.month, amount: Number(payment.amount) }, conn);
    await conn.commit();
    return res.json({ success: true });
  } catch (error) {
    await conn.rollback().catch(() => {});
    return serverError(res, 'undo cashback payment', error);
  } finally {
    conn.release();
  }
});

module.exports = { router, startCashbackJobs, closeAllMonths, closeRoomMonths };

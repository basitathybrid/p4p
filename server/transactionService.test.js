const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('./db');
const { importTransactions } = require('./transactionService');
const { easternDateString, addDays } = require('./easternTime');

test("upload recalculates reward tier from the player's 30 days of deposits", async () => {
  const tierUpdates = [];
  const insertedTransactions = [];
  const originalGetConnection = db.getConnection;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params) {
      if (sql.includes('FROM tier_thresholds')) {
        return [[
          { name: 'Bronze', minimum: 0 },
          { name: 'Silver', minimum: 5000 },
          { name: 'Gold', minimum: 10000 },
          { name: 'Diamond', minimum: 15000 },
        ]];
      }
      if (sql.includes("FROM applications WHERE status = 'approved' AND game_room_id = ?")) return [[{ phone: '19195550147' }]];
      if (sql.includes('SELECT transaction_id FROM transactions')) return [[]];
      if (sql.includes('INSERT INTO transactions')) {
        insertedTransactions.push({ sql, params });
        return [{}];
      }
      if (sql.includes('INSERT INTO customer_usage')) return [{}];
      if (sql.includes('FROM cashback_') || sql.includes('FROM deposit_point')) return [[]];
      if (sql.includes('FROM tier_period_lengths') || sql.includes('FROM free_tier_players')) return [[]];
      if (sql.includes('FROM customer_usage') && sql.includes('FOR UPDATE')) return [[{ phone: '19195550147', reward_tier: 'Bronze' }]];
      if (sql.includes('transaction_amount AS amount')) return [[{ phone: '19195550147', amount: '5600.00', at: `${easternDateString()} 10:00:00` }]];
      if (sql.includes('INSERT INTO notifications')) return [{ insertId: 1 }];
      if (sql.includes('SELECT * FROM notifications')) return [[{ id: 1 }]];
      if (sql.includes('UPDATE customer_usage SET period_volume')) {
        tierUpdates.push(params);
        return [{}];
      }
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) return [[{ transaction_count: 1 }]];
      if (sql.includes('FROM customer_login_days')) return [[]];
      if (sql.includes('FROM customer_points_ledger')) return [[]];
      if (sql.includes('FROM daily_missions')) return [[]];
      if (sql.includes("tier_welcome_month")) return [[{ active: 0 }]];
      if (sql.includes('FROM customers WHERE phone = ?')) return [[{ found: 1 }]];
      if (sql.includes('AS `left` FROM transactions')) return [[{ left: 1 }]];
      if (sql.includes('FROM game_room_payfe_rewards')) return [[]];
      if (sql.includes('FROM game_room_freezes') || sql.includes('FROM player_phone_changes')) return [[]];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  db.getConnection = async () => connection;
  try {
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      '9195550147,send-completed,send,2026-09-27,5600,560000,Completed,P3M,Golden Dragon',
    ].join('\n');

    const result = await importTransactions(csv, null, 1);

    assert.equal(result.success, true);
    assert.equal(tierUpdates.length, 1);
    const today = easternDateString();
    assert.deepEqual(tierUpdates[0], [5600, 0, `${today} 10:00:00`, addDays(today, 29), `${today} 10:00:00`, 'Silver', today, '19195550147', 1]);
    assert.deepEqual(insertedTransactions[0].params, [
      'send-completed',
      '19195550147',
      'send',
      '2026-09-27 00:00:00',
      5600,
      '560000',
      'Completed',
      'P3M',
      'Golden Dragon',
      1, // stored under the uploader's game room
    ]);
    assert.match(insertedTransactions[0].sql, /transaction_amount_sats/);
    assert.match(insertedTransactions[0].sql, /transaction_system, gr_name/);
  } finally {
    db.getConnection = originalGetConnection;
  }
});

test('lifetime volume includes only completed send transactions with a GR name', async () => {
  const aggregateQueries = [];
  const auditEvents = [];
  const originalGetConnection = db.getConnection;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params) {
      if (sql.includes('FROM tier_thresholds')) {
        return [[
          { name: 'Bronze', minimum: 0 },
          { name: 'Silver', minimum: 5000 },
          { name: 'Gold', minimum: 10000 },
          { name: 'Diamond', minimum: 15000 },
        ]];
      }
      if (sql.includes("FROM applications WHERE status = 'approved' AND game_room_id = ?")) return [[{ phone: '19195550147' }]];
      if (sql.includes('SELECT transaction_id FROM transactions')) return [[]];
      if (sql.includes('INSERT INTO transactions')) return [{}];
      if (sql.includes('INSERT INTO customer_usage')) {
        aggregateQueries.push(sql);
        return [{}];
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        auditEvents.push({ sql, params });
        return [{}];
      }
      if (sql.includes('FROM cashback_') || sql.includes('FROM deposit_point')) return [[]];
      if (sql.includes('FROM tier_period_lengths') || sql.includes('FROM free_tier_players')) return [[]];
      if (sql.includes('FROM customer_usage') && sql.includes('FOR UPDATE')) return [[{ phone: '19195550147', reward_tier: 'Bronze' }]];
      if (sql.includes('transaction_amount AS amount')) return [[]];
      if (sql.includes('UPDATE customer_usage SET period_volume')) return [{}];
      if (sql.includes('DATE_FORMAT(CURRENT_DATE()')) return [[{ today: '2026-09-27' }]];
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) return [[{ transaction_count: 3 }]];
      if (sql.includes('FROM customer_login_days')) return [[]];
      if (sql.includes('FROM customer_points_ledger')) return [[]];
      if (sql.includes('FROM daily_missions')) return [[]];
      if (sql.includes("tier_welcome_month")) return [[{ active: 0 }]];
      if (sql.includes('FROM customers WHERE phone = ?')) return [[{ found: 1 }]];
      if (sql.includes('AS `left` FROM transactions')) return [[{ left: 1 }]];
      if (sql.includes('FROM game_room_payfe_rewards')) return [[]];
      if (sql.includes('FROM game_room_freezes') || sql.includes('FROM player_phone_changes')) return [[]];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  db.getConnection = async () => connection;
  try {
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      '9195550147,send-completed,send,2026-09-27,10,1000,Completed,P3M,Golden Dragon',
      '9195550147,send-pending,send,2026-09-27,20,2000,Pending,P3M,Golden Dragon',
      '9195550147,buy-completed,buy,2026-09-27,30,3000,Completed,P3M,Golden Dragon',
    ].join('\n');

    const result = await importTransactions(csv, { id: 9, name: 'Supervisor', role: 'supervisor' }, 1);

    assert.equal(result.success, true);
    assert.equal(aggregateQueries.length, 1);
    assert.match(aggregateQueries[0], /transaction_type = 'send' AND LOWER\(TRIM\(transaction_status\)\) = 'completed' AND NULLIF\(TRIM\(gr_name\), ''\) IS NOT NULL/);
    // The count and the four totals leave out pending, failed and refunded transactions too.
    assert.match(aggregateQueries[0], /COUNT\(CASE WHEN LOWER\(TRIM\(transaction_status\)\) = 'completed' THEN 1 END\)/);
    for (const type of ['buy', 'send', 'receive', 'sell']) {
      assert.ok(aggregateQueries[0].includes(`transaction_type = '${type}' AND LOWER(TRIM(transaction_status)) = 'completed' THEN transaction_amount`), type);
    }
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0].params[3], 'transaction_csv_uploaded');
    assert.deepEqual(JSON.parse(auditEvents[0].params[6]), {
      imported: 3, duplicates: 0, unmatched: 0, invalid: 0, fromPayfe: 0, beforeSignup: 0, whileFrozen: 0, noLoginPlayers: 0,
    });
  } finally {
    db.getConnection = originalGetConnection;
  }
});

test('transaction upload reports the requested header names when required columns are missing', async () => {
  const result = await importTransactions('Phone Number,Transaction ID (Unique ID)\n9195550147,tx-1', null, 1);

  assert.equal(result.success, false);
  assert.equal(result.code, 'INVALID_HEADERS');
  assert.deepEqual(result.expectedHeaders, [
    'Phone Number',
    'Transaction ID (Unique ID)',
    'Transaction Type',
    'Transaction Date/Time',
    'Transaction Amount (USD)',
    'Transaction Amount (SATS)',
    'Transaction Status',
    'Transaction System',
    'GR Name',
  ]);
});
test('with PayFe rewards on, CSV rows from the start date are left out and earlier ones import', async () => {
  const inserted = [];
  const originalGetConnection = db.getConnection;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params) {
      if (sql.includes('FROM tier_thresholds')) return [[{ name: 'Bronze', minimum: 0 }]];
      if (sql.includes("FROM applications WHERE status = 'approved' AND game_room_id = ?")) return [[{ phone: '19195550147' }]];
      if (sql.includes('FROM customers WHERE phone = ?')) return [[{ found: 1 }]];
      if (sql.includes('AS `left` FROM transactions')) return [[{ left: 1 }]];
      if (sql.includes('FROM game_room_payfe_rewards')) return [[{ payfe_from: '2026-12-22 00:00:00' }]];
      if (sql.includes('FROM game_room_freezes') || sql.includes('FROM player_phone_changes')) return [[]];
      if (sql.includes('SELECT transaction_id FROM transactions')) return [[]];
      if (sql.includes('INSERT INTO transactions')) { inserted.push(params[0]); return [{}]; }
      if (sql.includes('INSERT INTO customer_usage')) return [{}];
      if (sql.includes('FROM cashback_') || sql.includes('FROM deposit_point')) return [[]];
      if (sql.includes('FROM tier_period_lengths') || sql.includes('FROM free_tier_players')) return [[]];
      if (sql.includes('FROM customer_usage') && sql.includes('FOR UPDATE')) return [[]];
      if (sql.includes('transaction_amount AS amount')) return [[]];
      if (sql.includes('UPDATE customer_usage SET period_volume')) return [{}];
      if (sql.includes("tier_welcome_month")) return [[]];
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) return [[{ transaction_count: 0 }]];
      if (sql.includes('FROM customer_login_days') || sql.includes('FROM customer_points_ledger') || sql.includes('FROM daily_missions')) return [[]];
      if (/^\s*(INSERT|UPDATE)/i.test(sql)) return [{}];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  db.getConnection = async () => connection;
  try {
    const csv = [
      'Phone Number,Transaction ID (Unique ID),Transaction Type,Transaction Date/Time,Transaction Amount (USD),Transaction Amount (SATS),Transaction Status,Transaction System,GR Name',
      '+19195550147,1000000000001,Send,2026-12-21 23:59:59 EST,10,1000,Completed,BCS,6326749',
      '+19195550147,1000000000002,Send,2026-12-22 00:00:00 EST,20,2000,Completed,BCS,6326749',
    ].join('\n');
    const result = await importTransactions(csv, null, 1);
    assert.equal(result.success, true);
    assert.deepEqual(inserted, ['1000000000001']);
    assert.deepEqual(result.fromPayfe.map((row) => row.transactionId), ['1000000000002']);
    assert.equal(result.totals.fromPayfe, 1);
  } finally {
    db.getConnection = originalGetConnection;
  }
});

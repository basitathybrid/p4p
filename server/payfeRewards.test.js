const test = require('node:test');
const assert = require('node:assert/strict');

const transactionService = require('./transactionService');
const { applyPayfeRewards, firstFullDay, planRewardWrites } = require('./payfeRewards');

// A stored PayFe payment as payfe_transactions gives it back; phone numbers are fictional.
const payfe = (fields) => ({
  reference_id: 'R1',
  transaction_id: '1000000000001',
  phone: '12025550111',
  transaction_type: 'send',
  transaction_status: 'Completed',
  transaction_system: 'BCS',
  gr_name: '6326749',
  amount_usd: '20.00',
  amount_sats: '21000',
  net_amount_usd: '19.93',
  occurred_at: '2026-12-22 10:00:00',
  ...fields,
});

test('a send counts at the full amount sent, before fees', () => {
  const { inserts } = planRewardWrites([payfe({ amount_usd: '100.00', net_amount_usd: '99.93', counts_before_fees: 1 })], new Map());
  assert.deepEqual([inserts[0].amountUsd, inserts[0].amountBeforeFeesUsd], [100, 100]);
  // Once stored, a fee that arrives later changes nothing.
  const stored = { transaction_id: '1000000000001', phone: '12025550111', transaction_type: 'send', transaction_amount: '100.00', transaction_status: 'Completed', source: 'payfe' };
  const later = planRewardWrites([payfe({ amount_usd: '100.00', net_amount_usd: '99.00', counts_before_fees: 1 })], new Map([['1000000000001', stored]]));
  assert.equal(later.inserts.length + later.updates.length, 0);
});

test('a send from before the change counts its amount after fees and keeps the amount before fees beside it', () => {
  const { inserts, updates } = planRewardWrites([payfe({})], new Map());
  assert.equal(updates.length, 0);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].amountUsd, 19.93);
  assert.equal(inserts[0].amountBeforeFeesUsd, 20);
  assert.equal(inserts[0].status, 'Completed');
  assert.equal(inserts[0].transactionId, '1000000000001');
});

test('a payout keeps its full amount', () => {
  const { inserts } = planRewardWrites([payfe({ transaction_type: 'receive', amount_usd: '300.00', net_amount_usd: null })], new Map());
  assert.equal(inserts[0].amountUsd, 300);
});

test('a CSV row with the same ID is replaced by the after-fee amount, once', () => {
  const csvRow = { transaction_id: '1000000000001', phone: '12025550111', transaction_type: 'send', transaction_amount: '20.00', transaction_status: 'Completed', source: 'csv' };
  const first = planRewardWrites([payfe({})], new Map([['1000000000001', csvRow]]));
  assert.equal(first.inserts.length, 0);
  assert.equal(first.updates.length, 1);
  assert.equal(first.updates[0].amountUsd, 19.93);

  const done = { ...csvRow, transaction_amount: '19.93', source: 'payfe' };
  const again = planRewardWrites([payfe({})], new Map([['1000000000001', done]]));
  assert.equal(again.inserts.length + again.updates.length, 0, 'nothing to do the second time');
});

test('a Pending payment that completes, and a refunded one, are updated', () => {
  const stored = { transaction_id: '1000000000001', phone: '12025550111', transaction_type: 'send', transaction_amount: '19.93', transaction_status: 'Pending', source: 'payfe' };
  const completed = planRewardWrites([payfe({})], new Map([['1000000000001', stored]]));
  assert.equal(completed.updates[0].status, 'Completed');
  assert.equal(completed.updates[0].previousStatus, 'Pending');

  const refunded = planRewardWrites([payfe({})], new Map([['1000000000001', { ...stored, transaction_status: 'Completed' }]]), new Set(['1000000000001']));
  assert.equal(refunded.updates[0].status, 'Refunded', 'a refunded payment stops counting');
});

test("a stored row of another player or type under the same ID is left alone", () => {
  const other = { transaction_id: '1000000000001', phone: '12025550999', transaction_type: 'send', transaction_amount: '20.00', transaction_status: 'Completed', source: 'csv' };
  const result = planRewardWrites([payfe({})], new Map([['1000000000001', other]]));
  assert.equal(result.inserts.length + result.updates.length, 0);
});

test('the start date can be no earlier than the first whole day PayFe covers', () => {
  assert.equal(firstFullDay('2026-12-20 11:22:03'), '2026-12-21');
  assert.equal(firstFullDay('2026-12-20 00:00:00'), '2026-12-20');
  assert.equal(firstFullDay('2026-12-31 09:00:00'), '2027-01-01');
  assert.equal(firstFullDay(null), null);
});

function fakeConn({ setting, payfeRows = [], refunds = [], stored = [], fullDue = 1, flagged = [] }) {
  const writes = [];
  return {
    writes,
    async query(sql, params) {
      if (sql.includes('AS full_due')) return [[{ full_due: fullDue }]];
      if (sql.includes('FROM transactions tx')) return [[]];
      if (sql.includes('FROM game_room_payfe_rewards')) return [[setting]];
      if (sql.includes('SELECT reference_id FROM payfe_transactions WHERE game_room_id = ? FOR UPDATE')) return [[]];
      if (sql.includes('rewards_pending = 1 FOR UPDATE')) return [flagged.map((id) => ({ transaction_id: id }))];
      if (sql.includes('SET rewards_pending = 0')) { writes.push({ cleared: params }); return [{}]; }
      if (sql.includes('SET full_pass_at = UTC_TIMESTAMP()')) { writes.push({ fullPassDone: params }); return [{}]; }
      if (sql.includes('FROM payfe_transactions payfe')) {
        writes.push({ select: 'payfe', params });
        return [payfeRows];
      }
      if (sql.includes('FROM payfe_transactions refund')) return [refunds];
      if (sql.includes('FROM transactions WHERE game_room_id = ? AND transaction_id IN (?)')) return [stored];
      if (sql.includes('INSERT INTO transactions')) { writes.push({ insert: params }); return [{}]; }
      if (sql.includes('UPDATE transactions SET')) { writes.push({ update: params }); return [{}]; }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

test('switched off, nothing is read or written', async () => {
  const conn = fakeConn({ setting: { enabled: 0, start_date: null } });
  const result = await applyPayfeRewards(conn, 1);
  assert.equal(result.enabled, false);
  assert.equal(conn.writes.length, 0);
});

test('switched on, PayFe payments since the start date are written and each player is refreshed once', async () => {
  const refreshed = [];
  const original = transactionService.refreshPlayerRewards;
  transactionService.refreshPlayerRewards = async (conn, phone, room, options) => { refreshed.push({ phone, room, dates: options.transactionDates }); };
  try {
    const conn = fakeConn({
      setting: { enabled: 1, start_date: '2026-12-22' },
      payfeRows: [
        payfe({}),
        payfe({ reference_id: 'R2', transaction_id: '1000000000002', amount_usd: '50.00', net_amount_usd: '49.93', occurred_at: '2026-12-22 11:00:00' }),
        payfe({ reference_id: 'R3', transaction_id: '1000000000003', transaction_status: 'Pending', occurred_at: '2026-12-22 12:00:00' }),
      ],
    });
    const result = await applyPayfeRewards(conn, 1);
    assert.deepEqual(conn.writes[0], { select: 'payfe', params: [1, '2026-12-22 00:00:00'] }, 'only from the start of the start date');
    assert.equal(result.inserted, 3);
    assert.equal(result.players, 1);
    const inserted = conn.writes.filter((write) => write.insert).map((write) => write.insert);
    assert.deepEqual(inserted.map((params) => [params[0], params[4], params[6], params[10]]), [
      ['1000000000001', 19.93, 'Completed', 20],
      ['1000000000002', 49.93, 'Completed', 50],
      ['1000000000003', 19.93, 'Pending', 20],
    ]);
    assert.deepEqual(refreshed, [{ phone: '12025550111', room: 1, dates: ['2026-12-22 10:00:00', '2026-12-22 11:00:00'] }],
      'missions are credited only for completed payments');
  } finally {
    transactionService.refreshPlayerRewards = original;
  }
});

// ---- Pre-launch checks ----

test('every status PayFe can send is copied as is; only "Completed" later counts toward rewards', () => {
  const statuses = ['Completed', 'Pending', 'Failed', 'Expired', 'Cancelled', 'Disputed', 'Chargeback', 'Reversed'];
  const rows = statuses.map((status, i) => payfe({ reference_id: `R${i}`, transaction_id: `T${i}`, transaction_status: status }));
  const { inserts } = planRewardWrites(rows, new Map());
  assert.deepEqual(inserts.map((w) => w.status), statuses);
});

test('a refund turns the payment to "Refunded" whatever its status was, and a re-plan changes nothing', () => {
  const rows = [payfe({ transaction_status: 'Completed' })];
  const refunded = new Set(['1000000000001']);
  const first = planRewardWrites(rows, new Map(), refunded);
  assert.equal(first.inserts[0].status, 'Refunded');
  const stored = new Map([['1000000000001', { phone: '12025550111', transaction_type: 'send', transaction_amount: '19.93', transaction_status: 'Refunded', source: 'payfe' }]]);
  assert.deepEqual(planRewardWrites(rows, stored, refunded), { inserts: [], updates: [] });
});

test('buy, send, receive and sell rows become transactions; unknown types and unreadable amounts are left out', () => {
  const { inserts } = planRewardWrites([
    payfe({ transaction_id: 'A', transaction_type: 'Gift' }),
    payfe({ transaction_id: 'B', transaction_type: 'receive', amount_usd: '45.10', net_amount_usd: null }),
    payfe({ transaction_id: 'C', amount_usd: null, net_amount_usd: null }),
  ], new Map());
  assert.deepEqual(inserts.map((w) => [w.transactionId, w.amountUsd]), [['B', 45.1]]);
});

test('between daily full passes, only flagged transactions are read, and their flags are cleared', async () => {
  const setting = { enabled: 1, start_date: '2026-12-21' };
  const idle = fakeConn({ setting, fullDue: 0, flagged: [] });
  const nothing = await applyPayfeRewards(idle, 1);
  assert.equal(nothing.mode, 'changes');
  assert.equal(idle.writes.length, 0, 'nothing flagged: no rows read, nothing written');

  const original = transactionService.refreshPlayerRewards;
  transactionService.refreshPlayerRewards = async () => ({});
  try {
    const busy = fakeConn({ setting, fullDue: 0, flagged: ['1000000000001'], payfeRows: [payfe({})] });
    const result = await applyPayfeRewards(busy, 1);
    assert.equal(result.mode, 'changes');
    const select = busy.writes.find((w) => w.select === 'payfe');
    assert.deepEqual(select.params.at(-1), ['1000000000001'], 'only the flagged IDs are read');
    assert.deepEqual(busy.writes.find((w) => w.cleared).cleared, [1, ['1000000000001']]);
    assert.ok(!busy.writes.some((w) => w.fullPassDone));

    const daily = fakeConn({ setting, fullDue: 1, payfeRows: [payfe({})] });
    const full = await applyPayfeRewards(daily, 1);
    assert.equal(full.mode, 'full');
    assert.equal(daily.writes.find((w) => w.select === 'payfe').params.length, 2, 'no ID filter on a full pass');
    assert.ok(daily.writes.some((w) => w.fullPassDone));
  } finally {
    transactionService.refreshPlayerRewards = original;
  }
});

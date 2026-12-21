const test = require('node:test');
const assert = require('node:assert/strict');

const { parsePayfeTime, planChanges, processReport } = require('./payfeReport');

const ROOM = '6326749';

// A PayFe row with sensible defaults; phone numbers are fictional (555 numbers).
const row = (fields) => ({
  phoneNumber: '+12025550111',
  transactionId: '00002001',
  referenceId: 'REF-1',
  transactionType: 'Send',
  isFee: false,
  transactionDateTime: '2026-12-21 15:00:00',
  amountUsd: 20,
  amountSats: 21000,
  transactionStatus: 'Completed',
  transactionSystem: 'BCS',
  grName: ROOM,
  ...fields,
});

// The sample reply on page 4 of PayFe's guide, as printed.
const PAYFE_GUIDE_SAMPLE = [
  { phoneNumber: '+12025550101', transactionId: '00001001', referenceId: 'REF-101', transactionType: 'Security Fee', isFee: true, transactionDateTime: '2026-12-11 17:27:35', amountUsd: 0.07, amountSats: 149, transactionStatus: 'Completed', transactionSystem: 'PayFe', grName: null },
  { phoneNumber: '+12025550101', transactionId: '00001001', referenceId: 'REF-102', transactionType: 'Wallet Fee', isFee: true, transactionDateTime: '2026-12-11 17:27:36', amountUsd: 0.84, amountSats: 1799, transactionStatus: 'Completed', transactionSystem: 'PayFe', grName: null },
  { phoneNumber: '+12025550102_OLD', transactionId: '00001001', referenceId: 'REF-102', transactionType: 'Receive', isFee: true, transactionDateTime: '2026-12-11 17:27:37', amountUsd: 0.84, amountSats: 1799, transactionStatus: 'Completed', transactionSystem: 'PayFe', grName: null },
  { phoneNumber: '+12025550103', transactionId: '00001002', referenceId: 'REF-103', transactionType: 'Send', isFee: false, transactionDateTime: '2026-12-13 04:03:02', amountUsd: 0.01, amountSats: 20, transactionStatus: 'Completed', transactionSystem: 'PayFe', grName: null },
  { phoneNumber: '+12025550104', transactionId: '00001003', referenceId: 'REF-104', transactionType: 'Buy', isFee: false, transactionDateTime: '2026-12-13 05:56:56', amountUsd: 30.00, amountSats: null, transactionStatus: 'Failed', transactionSystem: 'PayFe', grName: null },
];

test("PayFe's own sample has no game room rows, so nothing is kept", () => {
  const { transactions, counts, invalid } = processReport(PAYFE_GUIDE_SAMPLE, { roomCode: ROOM });
  assert.deepEqual(transactions, []);
  assert.deepEqual(invalid, []);
  assert.equal(counts.received, 5);
  assert.equal(counts.testRowsIgnored, 1, 'the _OLD row is PayFe test data');
  assert.equal(counts.otherRowsIgnored, 4);
});

test("a send to the room keeps its amount before fees and subtracts only the player's fees", () => {
  // The same shape as PayFe's fee example, but on a send to our room: a Security Fee and a
  // Wallet Fee charged to the player, plus the fee account's matching "Receive" for the wallet fee.
  const rows = [
    row({ referenceId: 'REF-201', amountUsd: 20.0 }),
    row({ referenceId: 'REF-202', transactionType: 'Security Fee', isFee: true, amountUsd: 0.07, transactionSystem: 'PayFe', grName: null, transactionDateTime: '2026-12-21 15:00:01' }),
    row({ referenceId: 'REF-203', transactionType: 'Wallet Fee', isFee: true, amountUsd: 0.84, transactionSystem: 'PayFe', grName: null, transactionDateTime: '2026-12-21 15:00:02' }),
    row({ phoneNumber: '+12025550999', referenceId: 'REF-203', transactionType: 'Receive', isFee: true, amountUsd: 0.84, transactionSystem: 'PayFe', grName: null, transactionDateTime: '2026-12-21 15:00:03' }),
  ];
  const { transactions, counts } = processReport(rows, { roomCode: ROOM });

  assert.equal(transactions.length, 1);
  const [send] = transactions;
  assert.equal(send.referenceId, 'REF-201');
  assert.equal(send.transactionId, '00002001', 'leading zeroes kept');
  assert.equal(send.phone, '12025550111');
  assert.equal(send.kind, 'payment');
  assert.equal(send.amountUsd, 20);
  assert.equal(send.feeUsd, 0.91, 'security fee + wallet fee, the wallet fee counted once');
  assert.equal(send.netAmountUsd, 19.09);
  assert.deepEqual(send.fees.map((fee) => fee.type), ['Security Fee', 'Wallet Fee']);
  assert.equal(counts.feeRowsCounted, 2);
  assert.equal(counts.feeRowsMirror, 1);
});

test('a "Receive" fee row on the same phone is still the mirror side and is not subtracted', () => {
  const rows = [
    row({ referenceId: 'REF-1' }),
    row({ referenceId: 'REF-2', transactionType: 'Wallet Fee', isFee: true, amountUsd: 0.5, grName: null }),
    row({ referenceId: 'REF-2', transactionType: 'Receive', isFee: true, amountUsd: 0.5, grName: null }),
  ];
  const [send] = processReport(rows, { roomCode: ROOM }).transactions;
  assert.equal(send.feeUsd, 0.5);
  assert.equal(send.netAmountUsd, 19.5);
});

test('fee arithmetic is exact in cents', () => {
  const rows = [
    row({ referenceId: 'REF-1', amountUsd: 0.3 }),
    row({ referenceId: 'REF-2', transactionType: 'Security Fee', isFee: true, amountUsd: 0.1, grName: null }),
    row({ referenceId: 'REF-3', transactionType: 'Wallet Fee', isFee: true, amountUsd: 0.2, grName: null }),
  ];
  const [send] = processReport(rows, { roomCode: ROOM }).transactions;
  assert.equal(send.feeUsd, 0.3);
  assert.equal(send.netAmountUsd, 0);
});

test('only BCS rows with our room code are kept', () => {
  const rows = [
    row({ referenceId: 'KEEP' }),
    row({ referenceId: 'OTHER-ROOM', grName: 'CK Sweeps' }),
    row({ referenceId: 'NO-ROOM', grName: null }),
    row({ referenceId: 'NOT-BCS', transactionSystem: 'PayFe' }),
    row({ referenceId: 'BUY', transactionType: 'Buy', transactionSystem: 'PayFe', grName: null }),
    row({ referenceId: 'LOWER-BCS', transactionSystem: 'bcs' }),
    row({ referenceId: 'ROOM-WITH-SPACES', grName: ` ${ROOM} ` }),
  ];
  const { transactions, counts } = processReport(rows, { roomCode: ROOM });
  assert.deepEqual(transactions.map((t) => t.referenceId).sort(), ['KEEP', 'LOWER-BCS', 'ROOM-WITH-SPACES']);
  assert.equal(counts.otherRowsIgnored, 4);
});

test('another room\'s fees are not attached to our sends', () => {
  const rows = [
    row({ referenceId: 'OURS', transactionId: '1' }),
    row({ referenceId: 'THEIRS', transactionId: '2', grName: 'CK Sweeps' }),
    row({ referenceId: 'THEIR-FEE', transactionId: '2', transactionType: 'Wallet Fee', isFee: true, amountUsd: 1, grName: null }),
  ];
  const { transactions } = processReport(rows, { roomCode: ROOM });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].feeUsd, 0);
});

test('phone numbers ending in _OLD are PayFe test data and are ignored', () => {
  const { transactions, counts } = processReport([row({ phoneNumber: '+12025550111_OLD' }), row({ referenceId: 'R2', phoneNumber: '+12025550111_old' })], { roomCode: ROOM });
  assert.deepEqual(transactions, []);
  assert.equal(counts.testRowsIgnored, 2);
});

test('a refund is a new row with the same transaction ID, linked to the original send', () => {
  const rows = [
    row({ referenceId: 'PAY', transactionId: '00003001', amountUsd: 50 }),
    row({ referenceId: 'PAY-FEE', transactionId: '00003001', transactionType: 'Security Fee', isFee: true, amountUsd: 0.07, grName: null }),
    row({ referenceId: 'BACK', transactionId: '00003001', transactionType: 'Receive', amountUsd: 50, transactionDateTime: '2026-12-21 18:00:00' }),
    row({ referenceId: 'OTHER-RECEIVE', transactionId: '00003002', transactionType: 'Receive', amountUsd: 10 }),
  ];
  const { transactions, counts } = processReport(rows, { roomCode: ROOM });
  const byRef = Object.fromEntries(transactions.map((t) => [t.referenceId, t]));

  assert.equal(byRef.PAY.kind, 'payment');
  assert.equal(byRef.PAY.netAmountUsd, 49.93);
  assert.equal(byRef.BACK.kind, 'refund');
  assert.equal(byRef.BACK.refundOfReferenceId, 'PAY');
  assert.equal(byRef.BACK.feeUsd, null, 'fees belong to the original send only');
  assert.equal(byRef['OTHER-RECEIVE'].kind, 'payment', 'a receive on its own transaction is not a refund');
  assert.equal(counts.refunds, 1);
  assert.equal(counts.roomTransactions, 2);
});

test('a row named as a refund or reversal counts as a refund even without its original in the report', () => {
  const { transactions } = processReport([row({ referenceId: 'REV', transactionType: 'Reversal' })], { roomCode: ROOM });
  assert.equal(transactions[0].kind, 'refund');
  assert.equal(transactions[0].refundOfReferenceId, null, 'the original is in an earlier report');
});

test('times are kept in UTC and converted to US Eastern like the CSV upload', () => {
  assert.deepEqual(parsePayfeTime('2026-12-21 15:00:00'), { utc: '2026-12-21 15:00:00', eastern: '2026-12-21 10:00:00' });
  assert.deepEqual(parsePayfeTime('2026-07-01 03:30:00'), { utc: '2026-07-01 03:30:00', eastern: '2026-06-30 23:30:00' }, 'summer time');
  assert.equal(parsePayfeTime('2026-02-30 10:00:00'), null);
  assert.equal(parsePayfeTime('2026-12-21T15:00:00Z'), null, 'PayFe always uses the space format');
});

test('unreadable rows are reported without phone numbers, and the rest still import', () => {
  const rows = [
    row({ referenceId: 'GOOD' }),
    row({ referenceId: null }),
    row({ referenceId: 'BAD-TIME', transactionDateTime: 'yesterday' }),
    row({ referenceId: 'NO-AMOUNT', amountUsd: null }),
    'not a row',
  ];
  const { transactions, invalid, counts } = processReport(rows, { roomCode: ROOM });
  assert.deepEqual(transactions.map((t) => t.referenceId), ['GOOD']);
  assert.equal(counts.invalid, 4);
  assert.ok(!JSON.stringify(invalid).includes('2025550111'), 'no phone numbers in the error list');
});

test('the same reference twice in one report is kept once, with the later status', () => {
  const rows = [row({ referenceId: 'R', transactionStatus: 'Pending' }), row({ referenceId: 'R', transactionStatus: 'Completed' })];
  const { transactions, counts } = processReport(rows, { roomCode: ROOM });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].status, 'Completed');
  assert.equal(transactions[0].completed, true);
  assert.equal(counts.repeatedInReport, 1);
});

test('a failed fee is not subtracted', () => {
  const rows = [row({ referenceId: 'R' }), row({ referenceId: 'F', transactionType: 'Wallet Fee', isFee: true, amountUsd: 1, grName: null, transactionStatus: 'Failed' })];
  assert.equal(processReport(rows, { roomCode: ROOM }).transactions[0].netAmountUsd, 20);
});

test('re-fetching: new rows insert, unchanged rows are skipped, a Pending that completed updates', () => {
  const first = processReport([
    row({ referenceId: 'A', transactionStatus: 'Pending' }),
    row({ referenceId: 'B', transactionId: '2' }),
  ], { roomCode: ROOM }).transactions;
  const stored = new Map(first.map((t) => [t.referenceId, t]));

  // An hour later the last 25 hours are fetched again: A completed, B is the same, C is new.
  const again = processReport([
    row({ referenceId: 'A', transactionStatus: 'Completed' }),
    row({ referenceId: 'B', transactionId: '2' }),
    row({ referenceId: 'C', transactionId: '3', transactionStatus: 'Pending' }),
  ], { roomCode: ROOM }).transactions;
  const plan = planChanges(again, stored);

  assert.deepEqual(plan.inserts.map((t) => t.referenceId), ['C']);
  assert.equal(plan.unchanged, 1);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].transaction.referenceId, 'A');
  assert.deepEqual(plan.updates[0].statusChange, { from: 'Pending', to: 'Completed' });
});

test('a fee that arrives in a later fetch updates the stored after-fee amount', () => {
  const firstFetch = processReport([row({ referenceId: 'A' })], { roomCode: ROOM }).transactions;
  const stored = new Map(firstFetch.map((t) => [t.referenceId, t]));
  assert.equal(firstFetch[0].netAmountUsd, 20);

  const refetch = processReport([
    row({ referenceId: 'A' }),
    row({ referenceId: 'FEE', transactionType: 'Wallet Fee', isFee: true, amountUsd: 0.84, grName: null }),
  ], { roomCode: ROOM }).transactions;
  const plan = planChanges(refetch, stored);
  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.updates[0].changed, ['feeUsd', 'netAmountUsd']);
  assert.equal(plan.updates[0].statusChange, null);
  assert.equal(plan.updates[0].transaction.netAmountUsd, 19.16);
});

test('the room code is required', () => {
  assert.throws(() => processReport([], { roomCode: '' }), /game room code/);
});

// ---- Pre-launch checks ----

test('bad rows are counted and skipped without stopping the good ones', () => {
  const rows = [
    null,
    'not a row',
    row({ referenceId: 'R-NOID', transactionId: '' }),
    row({ referenceId: 'R-BADDATE', transactionDateTime: '2026-02-30 10:00:00' }),
    row({ referenceId: 'R-ISO', transactionDateTime: '2026-12-21T15:00:00Z' }),
    row({ referenceId: 'R-TEXT', amountUsd: 'abc' }),
    row({ referenceId: 'R-NEG', amountUsd: -5 }),
    row({ referenceId: 'R-NOPHONE', phoneNumber: '' }),
    row({ referenceId: 'R-NOSTATUS', transactionStatus: '' }),
    row({ referenceId: 'R-GOOD', transactionId: '00009001' }),
  ];
  const { transactions, counts, invalid } = processReport(rows, { roomCode: ROOM });
  assert.deepEqual(transactions.map((t) => t.referenceId), ['R-GOOD']);
  assert.equal(counts.invalid, 9);
  assert.ok(!JSON.stringify(invalid).includes('2025550111'), 'reasons never include phone numbers');
});

test('fees worked out by hand: $123.45 send, $0.07 + $1.23 fees, a failed $5 fee -> $122.15 counts', () => {
  const rows = [
    row({ referenceId: 'S', transactionId: '7', amountUsd: 123.45 }),
    row({ referenceId: 'F1', transactionId: '7', isFee: true, transactionType: 'Security Fee', amountUsd: 0.07, transactionSystem: 'PayFe', grName: null }),
    row({ referenceId: 'F2', transactionId: '7', isFee: true, transactionType: 'Wallet Fee', amountUsd: 1.23, transactionSystem: 'PayFe', grName: null }),
    row({ referenceId: 'F3', transactionId: '7', isFee: true, transactionType: 'Partner Fee', amountUsd: 5, transactionStatus: 'Failed', transactionSystem: 'PayFe', grName: null }),
    // The fee account's side of the fee: not charged to the player again.
    row({ referenceId: 'F1', transactionId: '7', isFee: true, transactionType: 'Receive', phoneNumber: '+12025550999', amountUsd: 0.07, transactionSystem: 'PayFe', grName: null }),
  ];
  const [send] = processReport(rows, { roomCode: ROOM }).transactions;
  assert.equal(send.amountUsd, 123.45);
  assert.equal(send.feeUsd, 1.3);
  assert.equal(send.netAmountUsd, 122.15);
});

test('fees larger than the send leave $0, never a negative amount', () => {
  const rows = [
    row({ referenceId: 'S', transactionId: '8', amountUsd: 0.05 }),
    row({ referenceId: 'F', transactionId: '8', isFee: true, transactionType: 'Security Fee', amountUsd: 0.07, transactionSystem: 'PayFe', grName: null }),
  ];
  assert.equal(processReport(rows, { roomCode: ROOM }).transactions[0].netAmountUsd, 0);
});

test('rows arrive in any order and repeated: the result is the same', () => {
  const rows = [
    row({ referenceId: 'A', transactionId: '1', transactionDateTime: '2026-12-21 15:00:00' }),
    row({ referenceId: 'B', transactionId: '2', transactionDateTime: '2026-12-21 14:00:00', amountUsd: 7 }),
    row({ referenceId: 'FA', transactionId: '1', isFee: true, transactionType: 'Security Fee', amountUsd: 0.07, transactionSystem: 'PayFe', grName: null }),
  ];
  const forward = processReport(rows, { roomCode: ROOM }).transactions;
  const shuffled = processReport([rows[2], rows[1], rows[0], rows[1], rows[2]], { roomCode: ROOM }).transactions;
  assert.deepEqual(shuffled, forward);
  assert.deepEqual(forward.map((t) => t.referenceId), ['B', 'A'], 'oldest first');
});

test('a later row on a stored payment is kept only on the same phone and never when it is a fee', () => {
  const storedSends = new Map([['55', { referenceId: 'PAY', phone: '12025550111' }]]);
  const later = (fields) => row({ transactionId: '55', transactionType: 'Receive', transactionSystem: 'PayFe', grName: null, ...fields });
  const { transactions } = processReport([
    later({ referenceId: 'BACK' }),
    later({ referenceId: 'OTHER', phoneNumber: '+12025550199' }),
    later({ referenceId: 'FEE', isFee: true }),
    later({ referenceId: 'PAY' }),
  ], { roomCode: ROOM, storedSends });
  assert.deepEqual(transactions.map((t) => t.referenceId), ['BACK']);
  // Without the stored payment, the same rows are not the room's.
  assert.equal(processReport([later({ referenceId: 'BACK' })], { roomCode: ROOM }).transactions.length, 0);
});

test('times on the Eastern midnight boundary are converted exactly (UTC-5 in December)', () => {
  assert.equal(parsePayfeTime('2026-12-22 04:59:59').eastern, '2026-12-21 23:59:59');
  assert.equal(parsePayfeTime('2026-12-22 05:00:00').eastern, '2026-12-22 00:00:00');
  assert.equal(parsePayfeTime('2026-07-01 03:59:59').eastern, '2026-06-30 23:59:59', 'UTC-4 in summer');
});

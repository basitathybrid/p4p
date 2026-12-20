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

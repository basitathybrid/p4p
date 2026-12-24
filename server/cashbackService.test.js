const test = require('node:test');
const assert = require('node:assert/strict');
const { workOut, settle, readSettings } = require('./cashbackService');

const RULES = {
  steps: [{ tier: 'Bronze', minimum: 0, rate: 1 }, { tier: 'Silver', minimum: 2000, rate: 2 }, { tier: 'Gold', minimum: 9000, rate: 3 }, { tier: 'Diamond', minimum: 15000, rate: 5 }],
  limit: null, from: '2027-01-01 00:00:00', welcome: null, cap: null,
};
let nextId = 0;
const on = (day, amount, rules = RULES) => { nextId += 1; return { id: String(nextId), amount, at: `${day} 12:00:00`, rules }; };
const cashback = (...deposits) => workOut(deposits).map((row) => row.cashback);

test('a deposit is stacked on their 30 days, and each part earns the rate of its tier', () => {
  assert.deepEqual(cashback(on('2027-01-20', 15000), on('2027-02-01', 1000), on('2027-02-25', 1000)), [340, 50, 10]);
  assert.deepEqual(cashback(on('2027-01-02', 2500)), [30]);
  assert.deepEqual(cashback(on('2027-01-02', 30000)), [1090]);
  assert.deepEqual(workOut([on('2027-01-02', 2500)])[0].parts, [{ tier: 'Bronze', rate: 1, amount: 2000 }, { tier: 'Silver', rate: 2, amount: 500 }]);
  // Exactly at the line the next dollar already earns the new rate.
  assert.deepEqual(cashback(on('2027-01-02', 2000), on('2027-01-02', 100)), [20, 2]);
  // One deposit or many: the same total.
  const many = cashback(...Array.from({ length: 20 }, () => on('2027-01-02', 500)));
  assert.equal(many.reduce((sum, value) => sum + Math.round(value * 100), 0), 19000);
});

test('the rate starts again when the 30 days are over, not with the calendar month', () => {
  // The 1st of a month changes nothing inside the 30 days.
  assert.deepEqual(cashback(on('2027-01-31', 15000), on('2027-02-01', 1000)), [340, 50]);
  // Day 30 still counts; day 31 starts from Bronze.
  assert.deepEqual(cashback(on('2027-01-10', 15000), on('2027-02-08', 100)), [340, 5]);
  assert.deepEqual(cashback(on('2027-01-10', 15000), on('2027-02-09', 100)), [340, 1]);
  // Everything resets together: the $6,000 of January 25 is gone on January 31 too.
  assert.deepEqual(cashback(on('2027-01-01', 9000), on('2027-01-25', 6000), on('2027-02-01', 1000)), [160, 180, 10]);
});

test('cents never drift and part rates work', () => {
  const rules = { ...RULES, steps: RULES.steps.map((step) => ({ ...step, rate: 1.25 })) };
  assert.deepEqual(cashback(on('2027-01-02', '19.99', rules)), [0.25]);
  assert.deepEqual(cashback(on('2027-01-02', 0.1), on('2027-01-02', 1999.9), on('2027-01-02', 50)), [0, 20, 1]);
});

test('the limit covers the 30 days of the player', () => {
  const rules = { ...RULES, limit: 100 };
  const rows = workOut([on('2027-01-02', 5000, rules), on('2027-01-03', 5000, rules), on('2027-01-31', 100, rules), on('2027-02-01', 100, rules)]);
  assert.deepEqual(rows.map((row) => [row.cashback, row.limited]), [[80, false], [20, true], [0, true], [1, false]]);
});

test('deposits before the start earn nothing but still set the tier', () => {
  assert.deepEqual(cashback(on('2027-01-02', 15000, null), on('2027-01-10', 100)), [0, 5]);
  assert.deepEqual(cashback(on('2026-12-20', 15000), on('2027-01-10', 100)), [0, 5]);
});

test('Welcome Month earns the Diamond rate, and the tier it earned sets the rate while it is kept', () => {
  const welcome = { from: '2027-01-01 00:00:00', to: '2027-02-01 00:00:00', keptUntil: '2027-03-01' };
  const rules = { ...RULES, welcome };
  const deposits = [
    on('2026-12-30', 15000), // before it: starts nobody off as Diamond
    on('2027-01-05', 9000, rules),
    on('2027-02-20', 1000, rules), // Gold is kept
    on('2027-03-01', 6000, rules), // $5,000 more to Diamond, then $1,000 at 5%
    on('2027-03-02', 1000, rules), // over: from Bronze again
  ];
  const amounts = (list, now) => workOut(list, now).map((row) => row.cashback);
  assert.deepEqual(amounts(deposits, welcome), [0, 450, 30, 200, 10]);
  // The same after a newer Welcome Month took its place: the locked rules know the old one.
  assert.deepEqual(amounts(deposits, { from: '2027-06-01 00:00:00', to: '2027-07-01 00:00:00', keptUntil: '2027-07-30' }), [0, 450, 30, 200, 10]);
  // Ended early, after deposits were already counted with the planned end.
  assert.deepEqual(amounts([on('2027-01-05', 9000, rules), on('2027-02-10', 100, rules)], { ...welcome, to: '2027-01-08 10:00:00', keptUntil: '2027-02-06' }), [450, 1]);
  // The moment it ends the own tier decides; before the start date nothing is earned.
  const edge = [{ ...on('2027-01-31', 100, rules), at: '2027-01-31 23:59:59' }, { ...on('2027-02-01', 100, rules), at: '2027-02-01 00:00:00' }];
  assert.deepEqual(amounts(edge, welcome), [5, 1]);
  assert.deepEqual(amounts([on('2027-01-05', 100, { ...rules, from: '2027-01-10 00:00:00' })], welcome), [0]);
  // Held down by hand, and the limit counts here too.
  assert.deepEqual(amounts([on('2027-01-05', 100, { ...rules, cap: 'Silver' })], welcome), [2]);
  assert.deepEqual(amounts([on('2027-01-05', 9000, { ...rules, limit: 100 }), on('2027-02-05', 100, { ...rules, limit: 100 })], welcome), [100, 0]);
});

test('a tier set by hand holds the rate down, like the tier on the screen', () => {
  const rules = { ...RULES, cap: 'Silver' };
  assert.deepEqual(cashback(on('2027-01-02', 20000, rules), on('2027-01-03', 100, rules)), [20 + 18000 * 0.02, 2]);
  // It cannot lift a player who has not reached it.
  assert.deepEqual(cashback(on('2027-01-02', 100, { ...RULES, cap: 'Gold' })), [1]);
});

test('payments cover the oldest cashback first, and a refund comes off the next one', () => {
  const rows = [{ cashback: 90 }, { cashback: 30 }];
  const left = (paid) => { const result = settle(rows, paid); return [result.due, result.over, ...result.deposits.map((row) => row.due)]; };
  assert.deepEqual(left(0), [120, 0, 90, 30]);
  assert.deepEqual(left(90), [30, 0, 0, 30]);
  assert.deepEqual(left(100), [20, 0, 0, 20]);
  assert.deepEqual(left(150), [0, 30, 0, 0]);
  assert.deepEqual(settle([], 100), { due: 0, over: 100, deposits: [] });
});

test('settings are checked, and the start date is kept once running', () => {
  const off = { enabled: false, startDate: null };
  const body = { enabled: true, rates: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, monthlyLimit: null, startDate: '2027-02-01' };
  const today = '2027-01-05';
  assert.equal(readSettings(body, off, today).settings.startDate, '2027-02-01');
  assert.match(readSettings({ ...body, startDate: '2027-01-04' }, off, today).error, /today or up to 92/);
  assert.match(readSettings({ ...body, startDate: '2027-02-31' }, off, today).error, /Choose the day/);
  assert.match(readSettings({ ...body, rates: { ...body.rates, Gold: 21 } }, off, today).error, /Gold rate/);
  assert.match(readSettings({ ...body, rates: { ...body.rates, Gold: 1.005 } }, off, today).error, /Gold rate/);
  assert.match(readSettings({ ...body, monthlyLimit: 0 }, off, today).error, /The limit/);
  assert.equal(readSettings({ ...body, startDate: '2027-03-01' }, { enabled: true, startDate: '2027-01-01' }, today).settings.startDate, '2027-01-01');
  assert.equal(readSettings({ ...body, enabled: false }, { enabled: true, startDate: '2027-01-01' }, today).settings.startDate, null);
});

test('cashback follows a period of another length', () => {
  const lengths = [{ at: '2027-01-01 00:00:00', days: 60 }];
  const rows = workOut([on('2027-01-01', 15000), on('2027-03-01', 100), on('2027-03-02', 100)], null, lengths);
  assert.deepEqual(rows.map((row) => row.cashback), [340, 5, 1]);
});

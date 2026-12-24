const test = require('node:test');
const assert = require('node:assert/strict');
const { workOut, settle, readSettings, firstEarningDay } = require('./cashbackService');

const RULES = {
  steps: [{ tier: 'Bronze', minimum: 0, rate: 1 }, { tier: 'Silver', minimum: 2000, rate: 2 }, { tier: 'Gold', minimum: 9000, rate: 3 }, { tier: 'Diamond', minimum: 15000, rate: 5 }],
  limit: null, from: '2027-01-01 00:00:00', welcome: null, cap: null,
};
let nextId = 0;
const on = (day, amount, rules = RULES) => { nextId += 1; return { id: String(nextId), amount, at: `${day} 12:00:00`, rules }; };
const cashback = (...deposits) => workOut(deposits).map((row) => row.cashback);

test('a deposit is stacked on the last 30 days, and each part earns the rate of its tier', () => {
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

test('the rate follows the 30 days, not the calendar month', () => {
  // The 1st of a month changes nothing for a player whose deposits still count.
  assert.deepEqual(cashback(on('2027-01-31', 15000), on('2027-02-01', 1000)), [340, 50]);
  // Day 30 still counts, day 31 does not.
  assert.deepEqual(cashback(on('2027-01-10', 15000), on('2027-02-08', 100)), [340, 5]);
  assert.deepEqual(cashback(on('2027-01-10', 15000), on('2027-02-09', 100)), [340, 1]);
  // Someone who keeps depositing keeps the rate.
  assert.deepEqual(cashback(on('2027-01-01', 15000), on('2027-01-25', 15000), on('2027-02-10', 1000), on('2027-02-23', 1000), on('2027-02-24', 1000)), [340, 750, 50, 50, 20]);
});

test('cents never drift and part rates work', () => {
  const rules = { ...RULES, steps: RULES.steps.map((step) => ({ ...step, rate: 1.25 })) };
  assert.deepEqual(cashback(on('2027-01-02', '19.99', rules)), [0.25]);
  assert.deepEqual(cashback(on('2027-01-02', 0.1), on('2027-01-02', 1999.9), on('2027-01-02', 50)), [0, 20, 1]);
});

test('the limit covers any 30 days', () => {
  const rules = { ...RULES, limit: 100 };
  const rows = workOut([on('2027-01-02', 5000, rules), on('2027-01-03', 5000, rules), on('2027-01-31', 100, rules), on('2027-02-01', 100, rules)]);
  // Jan 2 earned $80, so $20 is left until it is 30 days old.
  assert.deepEqual(rows.map((row) => [row.cashback, row.limited]), [[80, false], [20, true], [0, true], [2, false]]);
});

test('deposits before the start earn nothing but still set the tier', () => {
  assert.deepEqual(cashback(on('2027-01-02', 15000, null), on('2027-01-10', 100)), [0, 5]);
  assert.deepEqual(cashback(on('2026-12-20', 15000), on('2027-01-10', 100)), [0, 5]);
});

test('Welcome Month earns nothing, and the tier it earned sets the rate while it is kept', () => {
  const rules = { ...RULES, welcome: { from: '2027-01-01 00:00:00', to: '2027-02-01 00:00:00', keptUntil: '2027-03-01' } };
  assert.deepEqual(cashback(
    on('2027-01-01', 9000, rules), on('2027-02-20', 1000, rules), // Gold is kept, whatever the last 30 days say
    on('2027-02-20', 9000, rules), // up to $9,000 it is Gold anyway, then Gold by itself
    on('2027-03-02', 1000, rules), // no longer kept: $10,000 in the last 30 days is Gold
    on('2027-04-10', 1000, rules),
  ), [0, 30, 270, 30, 10]);
  // Above the kept tier the player climbs as always.
  assert.deepEqual(cashback(on('2027-01-05', 9000, rules), on('2027-02-20', 16000, rules)), [0, 9000 * 0.03 + 6000 * 0.03 + 1000 * 0.05]);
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

test('cashback waits for Welcome Month to end', () => {
  const settings = { startDate: '2027-01-10' };
  assert.equal(firstEarningDay(settings, { active: true, endsOn: '2027-01-31' }), '2027-02-01');
  assert.equal(firstEarningDay(settings, { active: false, endsOn: '2027-01-31' }), '2027-01-10');
  assert.equal(firstEarningDay(settings, null), '2027-01-10');
});

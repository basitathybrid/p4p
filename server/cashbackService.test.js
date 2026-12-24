const test = require('node:test');
const assert = require('node:assert/strict');
const { workOut, settle, readSettings, firstEarningDay, tierOf } = require('./cashbackService');
const { addMonths, monthKey, monthName } = require('./tierPeriod');

const RULES = {
  steps: [{ tier: 'Bronze', minimum: 0, rate: 1 }, { tier: 'Silver', minimum: 2000, rate: 2 }, { tier: 'Gold', minimum: 9000, rate: 3 }, { tier: 'Diamond', minimum: 15000, rate: 5 }],
  limit: null, from: '2027-02-01 00:00:00', skip: null,
};
const on = (day, amount) => ({ amount, at: `2027-02-${String(day).padStart(2, '0')} 12:00:00` });
const cashback = (...deposits) => workOut(deposits, RULES).amount;

test('each part of the month earns the rate of the tier it falls in', () => {
  assert.equal(cashback(on(2, 500)), 5);
  assert.equal(cashback(on(2, 1200)), 12);
  assert.equal(cashback(on(2, 2500)), 30);
  assert.equal(cashback(on(2, 10000)), 190);
  assert.equal(cashback(on(2, 30000)), 1090);
  assert.equal(cashback(), 0);
  // One deposit or many small ones: the same.
  assert.equal(cashback(...Array.from({ length: 28 }, (_, index) => on(index + 1, 357.15))), cashback(on(1, 10000.2)));
  assert.deepEqual(workOut([on(1, 2500)], RULES).parts.map((part) => [part.amount, part.cashback]), [[2000, 20], [500, 10], [0, 0], [0, 0]]);
  assert.equal(tierOf(1999.99, RULES), 'Bronze');
  assert.equal(tierOf(2000, RULES), 'Silver');
});

test('cents never drift and part rates work', () => {
  const rules = { ...RULES, steps: RULES.steps.map((step) => ({ ...step, rate: 1.25 })) };
  assert.equal(workOut([on(1, '19.99'), on(1, '0.02')], rules).amount, 0.25);
  assert.equal(workOut([on(1, 0.1), on(1, 0.2)], RULES).deposits, 0.3);
});

test('the monthly limit caps the total', () => {
  const result = workOut([on(1, 10000)], { ...RULES, limit: 100 });
  assert.deepEqual([result.amount, result.earned, result.limited], [100, 190, true]);
});

test('deposits before the start or in Welcome Month earn nothing but still fill the tiers', () => {
  const late = { ...RULES, from: '2027-02-10 00:00:00' };
  const result = workOut([on(3, 2000), on(11, 100)], late);
  assert.deepEqual([result.deposits, result.counted, result.amount], [2100, 100, 2]);
  const skip = { ...RULES, skip: ['2027-02-05 00:00:00', '2027-02-08 00:00:00'] };
  assert.equal(workOut([on(1, 100), on(6, 5000), on(8, 100)], skip).amount, 3);
});

test('what is owed: earned less paid, and a refund after payment comes off another month', () => {
  const months = [{ month: '2027-02', amount: 90 }, { month: '2027-03', amount: 30 }];
  const due = (list, payments) => [...settle(list, payments).byMonth.values()].map((row) => row.due);
  assert.deepEqual(due(months, []), [90, 30]);
  // Paying the newer month first does not count as paying the older one.
  assert.deepEqual(due(months, [{ month: '2027-03', amount: 30 }]), [90, 0]);
  // February was paid at 100, then a refund made it 90: the 10 comes off March.
  assert.deepEqual(due(months, [{ month: '2027-02', amount: 100 }]), [0, 20]);
  // A late deposit after payment leaves the difference to pay.
  assert.deepEqual(due(months, [{ month: '2027-02', amount: 80 }]), [10, 30]);
  // Everything refunded: remembered until there is a month to take it from.
  assert.equal(settle([], [{ month: '2027-02', amount: 100 }]).over, 100);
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
  assert.match(readSettings({ ...body, monthlyLimit: 0 }, off, today).error, /monthly limit/);
  assert.equal(readSettings({ ...body, startDate: '2027-03-01' }, { enabled: true, startDate: '2027-01-01' }, today).settings.startDate, '2027-01-01');
  assert.equal(readSettings({ ...body, enabled: false }, { enabled: true, startDate: '2027-01-01' }, today).settings.startDate, null);
});

test('cashback waits for Welcome Month to end', () => {
  const settings = { startDate: '2027-01-10' };
  assert.equal(firstEarningDay(settings, { active: true, endsOn: '2027-01-31' }), '2027-02-01');
  assert.equal(firstEarningDay(settings, { active: false, endsOn: '2027-01-31' }), '2027-01-10');
  assert.equal(firstEarningDay(settings, null), '2027-01-10');
});

test('months turn over at midnight Eastern', () => {
  assert.equal(monthKey(new Date('2027-02-01T04:59:59Z')), '2027-01');
  assert.equal(monthKey(new Date('2027-02-01T05:00:00Z')), '2027-02');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(monthName('2027-02'), 'February');
});

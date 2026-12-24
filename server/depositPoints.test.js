const test = require('node:test');
const assert = require('node:assert/strict');
const { pointsFor, readSettings } = require('./depositPoints');

const STEPS = [['Bronze', 0, 1], ['Silver', 2000, 2], ['Gold', 9000, 3], ['Diamond', 15000, 5]].map(([tier, minimum, rate]) => ({ tier, minimum, rate }));
const RULES = { steps: STEPS, limit: null, from: '2027-01-01 00:00:00', welcome: null, cap: null, minDeposit: 100 };
let id = 0;
const on = (day, amount, { sent = amount, rules = RULES } = {}) => ({ id: `d${++id}`, amount, sent, at: `${day} 12:00:00`, rules });

test('a $100 deposit gives 100, 200, 300 or 500 points by tier', () => {
  const at = (before) => pointsFor([...(before ? [on('2027-01-01', before)] : []), on('2027-01-02', 100)]).at(-1);
  assert.deepEqual([at(0), at(2000), at(9000), at(15000)], [100, 200, 300, 500]);
  assert.deepEqual(pointsFor([on('2027-01-02', 250)]), [250]);
});

test('deposits under the minimum give none, but still count for the tier', () => {
  assert.deepEqual(pointsFor([on('2027-01-02', 99.99), on('2027-01-02', 20)]), [0, 0]);
  const small = Array.from({ length: 40 }, () => on('2027-01-02', 50));
  assert.equal(pointsFor([...small, on('2027-01-03', 100)]).at(-1), 200, '40 x $50 made the player Silver');
});

test('fees do not matter: $100 sent is $100', () => {
  assert.deepEqual(pointsFor([on('2027-01-02', 96.37, { sent: 100 })]), [100]);
  // Rounded once: $123.76 is 247.52 points as Silver.
  assert.equal(pointsFor([on('2027-01-01', 2000), on('2027-01-02', 122.58, { sent: 123.76 })])[1], 248);
  const welcome = { from: '2027-01-01 00:00:00', to: '2027-02-01 00:00:00', keptUntil: '2027-03-01' };
  assert.deepEqual(pointsFor([on('2027-01-02', 494.74, { sent: 499.3 })], welcome), [2497], '2,496.5 rounds up');
  assert.deepEqual(pointsFor([on('2027-01-02', 95, { sent: 99 })]), [0]);
});

test('Welcome Month gives the Diamond points, and points follow a new value', () => {
  const welcome = { from: '2027-01-01 00:00:00', to: '2027-02-01 00:00:00', keptUntil: '2027-03-01' };
  assert.deepEqual(pointsFor([on('2027-01-02', 100), on('2027-02-02', 100)], welcome), [500, 100]);
  assert.deepEqual(pointsFor([on('2027-01-02', 100, { rules: { ...RULES, scale: 20 } })]), [2000]);
});

test('the settings are checked', () => {
  const body = { enabled: true, perDollar: { Bronze: 1, Silver: 2, Gold: 3, Diamond: 5 }, minDeposit: 100 };
  assert.deepEqual(readSettings(body).settings, body);
  assert.match(readSettings({ ...body, minDeposit: 0 }).error, /smallest deposit/);
  assert.match(readSettings({ ...body, perDollar: { ...body.perDollar, Gold: '3' } }).error, /Gold/);
  assert.match(readSettings({}).error, /on or off/);
});

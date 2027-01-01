const test = require('node:test');
const assert = require('node:assert/strict');
const { addMonths, celebrated, readAmounts } = require('./monthlyBoard');

test('the month before is celebrated from the 1st, 5 AM US Eastern', () => {
  assert.equal(celebrated(new Date('2027-02-01T09:59:00Z')), null);
  assert.equal(celebrated(new Date('2027-02-01T10:00:00Z')), '2027-01');
  assert.equal(celebrated(new Date('2027-02-28T20:00:00Z')), '2027-01');
  assert.equal(celebrated(new Date('2027-03-01T04:30:00Z')), '2027-01'); // still February in New York
  assert.equal(celebrated(new Date('2027-01-15T12:00:00Z')), '2026-12');
  assert.deepEqual([addMonths('2026-12', 1), addMonths('2027-01', -1)], ['2027-01', '2026-12']);
});

test('six whole amounts, none above $1,000', () => {
  const good = { contributors: [1000, 500, 250], free_points: [0, 1, 100000] };
  assert.deepEqual(readAmounts(good, 100).amounts, good);
  for (const wrong of [[1, 2], [1, 2, -3], [1, 2, 3.5], [1, 2, '3'], [1, 2, null], [1, 2, 100001], null]) assert.ok(readAmounts({ ...good, free_points: wrong }, 100).error);
  assert.ok(readAmounts(null, 100).error);
});

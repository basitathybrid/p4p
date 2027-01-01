const test = require('node:test');
const assert = require('node:assert/strict');
const { firstDay, rank } = require('./leaderboard');

test('a day starts at midnight and a week on Monday, US Eastern', () => {
  assert.equal(firstDay('today', new Date('2027-01-02T04:59:59Z')), '2027-01-01');
  assert.equal(firstDay('today', new Date('2027-01-02T05:00:00Z')), '2027-01-02');
  assert.equal(firstDay('week', new Date('2027-01-04T04:59:59Z')), '2026-12-28'); // still Sunday there
  assert.equal(firstDay('week', new Date('2027-01-04T05:00:00Z')), '2027-01-04');
  assert.equal(firstDay('all'), null);
});

test('most points first, the earlier one of two with the same, nobody with nothing', () => {
  const player = (id, points, last) => ({ id, points, last });
  assert.deepEqual(rank([player('a', 10, '2027-01-02'), player('b', 30, '2027-01-02'), player('c', 10, '2027-01-01'), player('d', 0, '')]).map(({ id, rank: place }) => [id, place]), [['b', 1], ['c', 2], ['a', 3]]);
});

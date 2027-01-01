const test = require('node:test');
const assert = require('node:assert/strict');
const { readGift } = require('./manualPoints');

test('only a whole number of points, up to $1,000, with a key of its own', () => {
  const key = 'abcd-1234';
  assert.deepEqual(readGift({ points: 500, note: '  Happy   Hour ', key }, 100), { points: 500, note: 'Happy Hour', key });
  assert.equal(readGift({ points: 100000, key }, 100).points, 100000);
  for (const points of [0, -5, 1.5, '500', NaN, null, undefined, 100001]) assert.ok(readGift({ points, key }, 100).error, String(points));
  assert.ok(readGift({ points: 5, key, note: 'x'.repeat(121) }, 100).error);
  assert.ok(readGift({ points: 5 }, 100).error);
  assert.ok(readGift(null, 100).error);
});

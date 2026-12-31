const test = require('node:test');
const assert = require('node:assert/strict');
const { offer, readReward, timeLeft } = require('./commentRewards');

test('a reward needs whole numbers within the limits', () => {
  assert.deepEqual(readReward(undefined), { reward: null });
  assert.deepEqual(readReward(null), { reward: null });
  assert.deepEqual(readReward({ amount: 5, spots: 100, days: 3, extra: 1 }), { reward: { amount: 5, spots: 100, minutes: 4320, noLimit: false } });
  assert.equal(readReward({ amount: 5, spots: 100, days: 3, noLimit: true }).reward.noLimit, true);
  assert.equal(readReward({ amount: 5, spots: 100, minutes: 30 }).reward.minutes, 30);
  assert.equal(readReward({ amount: 5, spots: 100, days: 0, hours: 1, minutes: 30 }).reward.minutes, 90);
  for (const wrong of [{}, { amount: 0 }, { amount: 2.5 }, { amount: '5' }, { amount: 101 }, { spots: 0 }, { spots: 1001 }, { days: 0 }, { days: 31 }, { days: 30, minutes: 1 }, { hours: -1 }, { minutes: 1.5 }, { minutes: '5' }, { days: NaN }, { noLimit: 'yes' }]) {
    assert.ok(readReward(Object.keys(wrong).length ? { amount: 5, spots: 100, days: 3, ...wrong } : wrong).error, JSON.stringify(wrong));
  }
});

test('the offer and the time left read well', () => {
  assert.equal(offer({ amount: 5, spots: 100 }), 'First 100 to comment get $5');
  assert.equal(offer({ amount: 5, spots: 1 }), 'First to comment gets $5');
  assert.equal(timeLeft(3 * 86400 - 2), '3 days');
  assert.equal(timeLeft(2 * 86400 - 1), '48 hours');
  assert.equal(timeLeft(3599), '1 hour');
  assert.equal(timeLeft(5400), '1 hour 30 minutes');
  assert.equal(timeLeft(1800), '30 minutes');
  assert.equal(timeLeft(5), '1 minute');
});

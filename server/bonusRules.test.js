const test = require('node:test');
const assert = require('node:assert/strict');
const { allowed, decide, periodOf, refusal, staffRefusal } = require('./bonusRules');

const player = (changes = {}) => decide({ loaded: 25, byHand: false, tier: 'Bronze', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 100, ...changes });

test('free rewards open at $25 loaded, not a cent earlier, or by hand', () => {
  assert.equal(player({ loaded: 0 }).unlocked, false);
  assert.equal(player({ loaded: 24.99 }).unlocked, false);
  assert.equal(player({ loaded: 25 }).unlocked, true);
  assert.equal(player({ loaded: 0, byHand: true }).unlocked, true);
  assert.equal(allowed(player({ loaded: 24.99, tier: 'Diamond' }), 100), 0);
  assert.equal(refusal(player({ loaded: 10 })).code, 'BONUS_LOCKED');
  assert.match(staffRefusal(player({ loaded: 10 }), 'Ann').message, /Ann has loaded \$10 of the \$25/);
});

test('a Bronze player gets at most $25 in their 30 days, birthday included', () => {
  assert.equal(allowed(player(), 100000), 2500);
  assert.equal(allowed(player({ usedPoints: 2400 }), 500), 100);
  assert.equal(allowed(player({ usedPoints: 2500 }), 5), 0);
  assert.equal(allowed(player({ usedPoints: 9000 }), 5), 0);
  assert.equal(player({ usedPoints: 1000, birthdayDollars: 10 }).left, 5);
  assert.equal(allowed(player({ birthdayDollars: 25 }), 5), 0);
  assert.equal(refusal(player({ birthdayDollars: 25 })).code, 'BONUS_LIMIT');
  assert.equal(refusal(player({ usedPoints: 2400 })), null);
});

test('Silver and above have no limit once unlocked', () => {
  for (const tier of ['Silver', 'Gold', 'Diamond']) {
    const status = player({ tier, usedPoints: 90000 });
    assert.equal(status.left, null);
    assert.equal(allowed(status, 700), 700);
    assert.equal(refusal(status), null);
  }
});

test('the limit follows the room rate for $1', () => {
  assert.equal(allowed(player({ pointsPerDollar: 1000 }), 100000), 25000);
  assert.equal(player({ pointsPerDollar: 1000, usedPoints: 5000 }).used, 5);
});

test("a player's 30 days start on their sign-up day, not on the 1st", () => {
  assert.deepEqual(periodOf('2026-12-26', '2026-12-26'), { from: '2026-12-26', resetsOn: '2027-01-25' });
  assert.deepEqual(periodOf('2026-12-26', '2027-01-24'), { from: '2026-12-26', resetsOn: '2027-01-25' });
  assert.deepEqual(periodOf('2026-12-26', '2027-01-25'), { from: '2027-01-25', resetsOn: '2027-02-24' });
  assert.deepEqual(periodOf('2026-10-01', '2027-03-20'), { from: '2027-02-28', resetsOn: '2027-03-30' }); // over the clock change too
  // Damian's words for the player; the day the 30 days start again stands in the rewards panel (client/src/bonusRules.js).
  assert.equal(refusal(player({ birthdayDollars: 25, resetsOn: '2027-01-25' })).message, "You've reached max rewards for this tier. Reach Silver to earn more.");
  assert.match(staffRefusal(player({ birthdayDollars: 25, resetsOn: '2027-01-25' }), 'Ann').message, /starts again on Jan 25/);
  assert.equal(player({ tier: 'Gold', resetsOn: '2027-01-25' }).resetsOn, null);
});

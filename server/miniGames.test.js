const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_LIMITS, believable, gameName, readSettings, standing, weekStart } = require('./miniGames');

test('a run counts no faster than the game can be played, and no more than it can give', () => {
  assert.equal(believable('knockout-kang', 20, 2), 2);
  assert.equal(believable('knockout-kang', 20, 60), 20);
  assert.equal(believable('knockout-kang', 900, 6000), 20);
  assert.equal(believable('gorilla-smash', 50, 5), 0);
  assert.equal(believable('gorilla-smash', 50, 45), 10);
  assert.equal(believable('gorilla-smash', 50, 200), 50);
  // Only whole waves count.
  assert.equal(believable('gorilla-smash', 29, 6000), 20);
});

test('a week is Monday to Sunday', () => {
  assert.equal(weekStart('2026-12-28'), '2026-12-28');
  assert.equal(weekStart('2026-12-30'), '2026-12-28');
  assert.equal(weekStart('2027-01-03'), '2026-12-28');
  assert.equal(weekStart('2027-01-04'), '2027-01-04');
});

test('each tier has its own limit, and the rules for everything free come first', () => {
  const at = (bonus, won = 0) => standing({ limits: DEFAULT_LIMITS, bonus: { unlocked: true, leftPoints: null, tier: 'Bronze', ...bonus }, won, week: '2026-12-28' });
  assert.deepEqual(['Bronze', 'Silver', 'Gold', 'Diamond'].map((tier) => at({ tier }).left), [500, 1000, 1500, 2500]);
  assert.equal(at({}, 480).left, 20);
  assert.match(at({}, 500).message, /all your 500 points of this week\. New points start on Jan 4/);
  assert.equal(at({ tier: 'Silver' }, 500).left, 500);
  assert.equal(at({ leftPoints: 30 }).left, 30);
  assert.deepEqual([at({ leftPoints: 0 }).reason, at({ unlocked: false, leftPoints: 0 }).reason], ['bonus', 'locked']);
  // A limit the master account made smaller never goes below nothing.
  assert.equal(at({}, 900).left, 0);
});

test('settings are whole numbers for all four tiers', () => {
  assert.deepEqual(readSettings({ enabled: true, limits: DEFAULT_LIMITS, extra: 1 }), { enabled: true, limits: DEFAULT_LIMITS });
  for (const body of [null, {}, { enabled: true }, { enabled: 'yes', limits: DEFAULT_LIMITS }, { enabled: true, limits: { ...DEFAULT_LIMITS, Gold: -1 } }, { enabled: true, limits: { ...DEFAULT_LIMITS, Gold: 1.5 } }, { enabled: true, limits: { ...DEFAULT_LIMITS, Gold: '5' } }]) {
    assert.ok(readSettings(body).error, JSON.stringify(body));
  }
});

test('games have a name for the points history', () => {
  assert.equal(gameName('gorilla-smash'), 'Gorilla Smash');
  assert.equal(gameName('gone'), 'Free game');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_LIMITS, believable, gameName, readSettings, standing, weekStart, weekday } = require('./miniGames');

test('a run counts no faster than the game can be played, and no more than it can give', () => {
  assert.equal(believable('knockout-kang', 20, 21), 6);
  assert.equal(believable('knockout-kang', 20, 60), 16);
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

test('the server plays the games by their own rules', () => {
  const { ENGINES, build, enginePath } = require('./games/build-engines');
  for (const engine of Object.keys(ENGINES)) assert.equal(require('node:fs').readFileSync(enginePath(engine), 'utf8'), build(engine), 'run node server/games/build-engines.js');
  assert.deepEqual(['2026-12-28', '2027-01-02', '2027-01-03'].map(weekday), [1, 6, 7]);
});

test('each tier has its own limit, and the rules for everything free come first', () => {
  const at = (bonus, done = 0) => standing({ limits: DEFAULT_LIMITS, bonus: { unlocked: true, leftPoints: null, tier: 'Bronze', ...bonus }, done, week: '2026-12-28' });
  assert.deepEqual(['Bronze', 'Silver', 'Gold', 'Diamond'].map((tier) => at({ tier }).left), [500, 1000, 1500, 2500]);
  assert.equal(at({}, 480).left, 20);
  assert.match(at({}, 500).message, /all your 500 points of this week\. New points start on Jan 4/);
  assert.equal(at({ tier: 'Silver' }, 500).left, 500);
  assert.equal(at({ leftPoints: 30 }).left, 30);
  assert.deepEqual([at({ leftPoints: 0 }).reason, at({ unlocked: false, leftPoints: 0 }).reason], ['bonus', 'locked']);
  // A limit the master account made smaller never goes below nothing.
  assert.equal(at({}, 900).left, 0);
});

test('the points of a week are all or nothing, until Monday 12 AM Eastern', () => {
  const at = (meter, bonus) => standing({ limits: DEFAULT_LIMITS, bonus: { unlocked: true, leftPoints: null, tier: 'Bronze', ...bonus }, week: '2026-12-28', ...meter });
  const part = at({ progress: 120 });
  assert.deepEqual([part.won, part.target, part.left, part.ready, part.reason, part.endsAt, part.nextTier], [120, 500, 380, 0, null, '2027-01-04T00:00:00-05:00', 'Silver']);
  const full = at({ progress: 500 });
  assert.deepEqual([full.left, full.ready, full.reason], [0, 500, 'claim']);
  assert.match(full.message, /Claim your 500 points/);
  assert.deepEqual([at({ ready: 500, readyWeek: 500 }).reason, at({ done: 500 }).reason], ['claim', 'week']);
  // A full meter of the week before waits, while the new week fills its own.
  assert.deepEqual([at({ ready: 500, progress: 20 }).ready, at({ ready: 500, progress: 20 }).left], [500, 480]);
  // Moving up opens more; a smaller rest of Bronze's $25 makes a smaller meter.
  assert.deepEqual([at({ done: 500 }, { tier: 'Silver' }).left, at({ done: 500 }, { tier: 'Silver' }).target], [500, 1000]);
  assert.deepEqual([at({ progress: 100 }, { leftPoints: 300 }).target, at({ progress: 300 }, { leftPoints: 300 }).reason], [300, 'claim']);
  assert.deepEqual([at({ progress: 100 }, { unlocked: false, leftPoints: 0 }).reason, at({ progress: 100 }, { unlocked: false, leftPoints: 0 }).ready], ['locked', 0]);
  assert.equal(at({}, { tier: 'Diamond' }).nextTier, null);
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
  assert.equal(gameName('weekly-claim'), 'the mini games');
});

test('Perk Pop: the same moves on the same board always end the same, and a lost level gives nothing', () => {
  const PerkPop = require('./games/perkPopEngine');
  const { perkPopWon, seedOf } = require('./miniGames');
  const seed = seedOf('some-run');
  assert.equal(seed, seedOf('some-run'));
  assert.notEqual(seed, seedOf('other-run'));
  const [game, moves] = [new PerkPop({ seed, level: 1 }), [['blast', 24], ['shuffle', null]]];
  game.booster('blast', 24);
  game.booster('shuffle', null);
  while (game.state.status === 'playing') { const { a, b } = game.hint(); game.swap(a, b); moves.push([a, b]); }
  assert.equal(game.state.status, 'won');
  assert.equal(perkPopWon(seed, 1, moves), true);
  assert.equal(perkPopWon(seed + 1, 1, moves), false);
  assert.equal(perkPopWon(seed, 12, moves), false);
  assert.equal(perkPopWon(seed, 1, moves.slice(0, -1)), false);
});

test('the game on the phone and the server play by the same rules', () => {
  const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, file), 'utf8');
  assert.equal(read('games/perkPopEngine.js'), read('../client/public/play/perk-pop/engine.js'));
});

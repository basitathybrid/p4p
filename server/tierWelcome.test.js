const test = require('node:test');
const assert = require('node:assert/strict');
const { shownTierSql, earnedTierSql, easternMidnightUtc, oneMonthAfter, validateEndDate } = require('./tierWelcome');
const { easternDateString, addDays } = require('./easternTime');
const { recentStartWall, tierLastsUntil } = require('./tierPeriod');

test('a hand-set tier wins, then the welcome month, then the earned tier', () => {
  const sql = shownTierSql('u');
  assert.ok(sql.indexOf('THEN u.tier_override') < sql.indexOf("THEN 'Diamond'"));
  assert.ok(sql.indexOf("THEN 'Diamond'") < sql.indexOf('ELSE COALESCE(u.reward_tier'));
  // It only ever holds a player down: when older deposits drop off and they earn less, it waits.
  assert.match(earnedTierSql(''), /tier_override \+ 0 <= reward_tier \+ 0/);
});

test('the month ends at midnight Eastern, winter and summer', () => {
  assert.equal(easternMidnightUtc('2027-01-10').toISOString(), '2027-01-10T05:00:00.000Z');
  assert.equal(easternMidnightUtc('2027-07-10').toISOString(), '2027-07-10T04:00:00.000Z');
});

test('one month later stays inside the month', () => {
  assert.equal(oneMonthAfter('2026-12-09'), '2027-01-09');
  assert.equal(oneMonthAfter('2027-01-31'), '2027-02-28');
});

test('end date must be a real date after today and at most 92 days away', () => {
  const today = easternDateString();
  assert.match(validateEndDate(today), /after today/);
  assert.match(validateEndDate('2027-02-30'), /valid end date/);
  assert.equal(validateEndDate(addDays(today, 30)), null);
  assert.match(validateEndDate(addDays(today, 93)), /at most 92 days/);
});

const thresholds = [['Bronze', 300], ['Silver', 2000], ['Gold', 9000], ['Diamond', 15000]].map(([name, minimum]) => ({ name, minimum }));

test('a deposit counts for 30 days: made on day 1, gone on day 31', () => {
  // $15,000 on January 20 and nothing else: Diamond through February 18, down on February 19.
  assert.equal(recentStartWall('2027-02-18'), '2027-01-20 00:00:00');
  assert.equal(recentStartWall('2027-02-19'), '2027-01-21 00:00:00');
  const deposits = [{ day: '2027-01-20', amount: '15000.00' }];
  assert.equal(tierLastsUntil({ tier: 'Diamond', today: '2027-01-20', deposits, thresholds }), '2027-02-18');
  assert.equal(tierLastsUntil({ tier: 'Diamond', today: '2027-02-18', deposits, thresholds }), '2027-02-18');
});

test('how long a tier lasts follows the deposit that holds it up', () => {
  const deposits = [{ day: '2027-01-05', amount: 6000 }, { day: '2027-01-20', amount: 4000 }];
  assert.equal(tierLastsUntil({ tier: 'Gold', today: '2027-01-25', deposits, thresholds }), '2027-02-03');
  assert.equal(tierLastsUntil({ tier: 'Silver', today: '2027-02-10', deposits: deposits.slice(1), thresholds }), '2027-02-18');
  assert.equal(tierLastsUntil({ tier: 'Bronze', today: '2027-01-25', deposits, thresholds }), null);
  // Kept from Welcome Month, unless newer deposits hold it longer.
  const welcome = { welcomeVolume: 10000, welcomeUntil: '2027-03-01', thresholds };
  assert.equal(tierLastsUntil({ tier: 'Gold', today: '2027-02-05', deposits: [], ...welcome }), '2027-03-01');
  assert.equal(tierLastsUntil({ tier: 'Gold', today: '2027-02-05', deposits: [{ day: '2027-02-05', amount: 9000 }], ...welcome }), '2027-03-06');
});

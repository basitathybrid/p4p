const test = require('node:test');
const assert = require('node:assert/strict');
const { shownTierSql, earnedTierSql, easternMidnightUtc, oneMonthAfter, nameOf, liftedTier, validateEndDate, validateStartDate } = require('./tierWelcome');
const { easternDateString, addDays } = require('./easternTime');
const { currentPeriod, assignPeriods } = require('./tierPeriod');

test('a hand-set tier wins, then the welcome month, then the earned tier', () => {
  // The hand-set tier only ever holds a player down (LEAST), the free tier only lifts (GREATEST).
  assert.match(shownTierSql('u'), /^ELT\(LEAST\(COALESCE\(u\.tier_override \+ 0, 4\), GREATEST\(COALESCE\(u\.reward_tier \+ 0, 1\)/);
  assert.match(earnedTierSql(''), /^ELT\(LEAST\(COALESCE\(tier_override \+ 0, 4\), COALESCE\(reward_tier \+ 0, 1\)\), 'Bronze'/);
  assert.deepEqual([liftedTier('Bronze', 'Silver'), liftedTier('Gold', 'Silver'), liftedTier('Silver', null)], ['Silver', 'Gold', 'Silver']);
});

test('it is named after its tier and length; Diamond for a month is the Diamond Welcome Month', () => {
  const names = [['Silver', '2027-01-01'], ['Silver', '2027-01-07'], ['Gold', '2027-02-01'], ['Gold', '2027-03-01'], ['Diamond', '2027-01-05'], ['Diamond', '2027-02-01']];
  assert.deepEqual(names.map(([tier, end]) => nameOf(tier, '2027-01-01', end)), ['Silver Day', 'Silver Days', 'Gold Month', 'Gold Months', 'Diamond Days', 'Diamond Welcome Month']);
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
  assert.equal(validateEndDate(today), null, 'one day');
  assert.match(validateEndDate(addDays(today, -1)), /cannot be before today/);
  assert.match(validateEndDate('2027-02-30'), /valid end date/);
  assert.equal(validateEndDate(addDays(today, 30)), null);
  assert.match(validateEndDate(addDays(today, 93)), /at most 92 days/);
});

test('a planned month starts today or later, and its end counts from its start', () => {
  const today = easternDateString();
  const start = addDays(today, 60);
  assert.equal(validateStartDate(today), null);
  assert.match(validateStartDate(addDays(today, -1)), /cannot be before today/);
  assert.match(validateStartDate(addDays(today, 366)), /at most 365 days/);
  assert.match(validateStartDate('2027-02-30'), /valid start date/);
  assert.match(validateEndDate(addDays(start, -1), start), /before the start date/);
  assert.equal(validateEndDate(addDays(start, 92), start), null);
  assert.match(validateEndDate(addDays(start, 93), start), /at most 92 days after the start date/);
});

const on = (day, amount) => ({ at: `${day} 12:00:00`, amount });

test('30 days from the first deposit, then everything is back to zero', () => {
  const deposits = [on('2027-01-01', '9000.00'), on('2027-01-25', '6000.00')];
  assert.deepEqual(currentPeriod(deposits, null, '2027-01-25'), { volume: 15000, from: '2027-01-01 12:00:00', ends: '2027-01-30' });
  assert.equal(currentPeriod(deposits, null, '2027-01-30').volume, 15000, 'day 30');
  assert.deepEqual(currentPeriod(deposits, null, '2027-01-31'), { volume: 0, from: null, ends: null }, 'day 31: also the newer deposit');
  assert.equal(currentPeriod([], null, '2027-01-31').volume, 0);
});

test('the next 30 days start with the next deposit', () => {
  const deposits = [on('2027-01-01', 15000), on('2027-01-31', 100), on('2027-02-10', 200), on('2027-05-05', 0.1), on('2027-05-06', 0.2)];
  assert.deepEqual(currentPeriod(deposits.slice(0, 3), null, '2027-02-10'), { volume: 300, from: '2027-01-31 12:00:00', ends: '2027-03-01' });
  assert.deepEqual(currentPeriod(deposits, null, '2027-05-06'), { volume: 0.3, from: '2027-05-05 12:00:00', ends: '2027-06-03' });
  // Over New Year and the clock change alike.
  assert.equal(currentPeriod([on('2026-12-15', 1)], null, '2026-12-15').ends, '2027-01-13');
  assert.equal(currentPeriod([on('2027-03-01', 1)], null, '2027-03-01').ends, '2027-03-30');
});

test('Welcome Month starts everyone from zero, and its deposits count until 29 days after it', () => {
  const welcome = { from: '2027-01-05 09:00:00', to: '2027-02-01 00:00:00', keptUntil: '2027-03-01' };
  const before = on('2027-01-02', 15000);
  assert.equal(currentPeriod([before], welcome, '2027-01-05').volume, 0, 'earlier deposits stop counting');
  const during = [before, on('2027-01-06', 4000), on('2027-01-31', 6000)];
  const period = { from: welcome.from, ends: '2027-03-01' };
  assert.deepEqual(currentPeriod(during, welcome, '2027-02-20'), { volume: 10000, ...period });
  assert.deepEqual(currentPeriod([...during, on('2027-02-15', 5000)], welcome, '2027-03-01'), { volume: 15000, ...period }, 'new deposits add to it');
  assert.equal(currentPeriod(during, welcome, '2027-03-02').volume, 0);
  // Without a deposit during it, their own 30 days start with the first one after it.
  assert.deepEqual(currentPeriod([before, on('2027-02-02', 50)], welcome, '2027-02-02'), { volume: 50, from: '2027-02-02 12:00:00', ends: '2027-03-03' });
  const periods = assignPeriods([...during, on('2027-03-02', 1)], () => welcome);
  assert.deepEqual(periods.map((item) => item.ends), ['2027-01-31', '2027-03-01', '2027-03-01', '2027-03-31']);
});

test('a new length counts from the next period, and the one a player is in stays', () => {
  const lengths = [{ at: '2027-01-10 09:00:00', days: 60 }, { at: '2027-06-01 09:00:00', days: 14 }];
  const deposits = [on('2027-01-01', 9000), on('2027-01-20', 100), on('2027-01-31', 500), on('2027-03-31', 50), on('2027-06-01', 5)];
  const ends = assignPeriods(deposits, () => null, lengths).map((period) => period.ends);
  // 30 days from January 1; then 60 from January 31; 60 from March 31 would end May 29; then 14.
  assert.deepEqual(ends, ['2027-01-30', '2027-01-30', '2027-03-31', '2027-03-31', '2027-06-14']);
  assert.equal(currentPeriod(deposits.slice(0, 3), null, '2027-03-31', lengths).volume, 500);
  assert.equal(currentPeriod(deposits.slice(0, 3), null, '2027-04-01', lengths).volume, 0);
  // The same day as the change, but before it: still 30 days.
  assert.equal(assignPeriods([{ at: '2027-01-10 08:59:59' }, ], () => null, lengths)[0].ends, '2027-02-08');
  assert.equal(assignPeriods([{ at: '2027-01-10 09:00:00' }], () => null, lengths)[0].ends, '2027-03-10');
});

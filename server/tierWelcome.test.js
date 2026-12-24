const test = require('node:test');
const assert = require('node:assert/strict');
const { shownTierSql, earnedTierSql, easternMidnightUtc, oneMonthAfter, validateEndDate } = require('./tierWelcome');
const { easternDateString, addDays } = require('./easternTime');
const { keptThroughMonth } = require('./tierMonth');

test('a hand-set tier wins, then the welcome month, then the earned tier', () => {
  const sql = shownTierSql('u');
  assert.ok(sql.indexOf('THEN u.tier_override') < sql.indexOf("THEN 'Diamond'"));
  assert.ok(sql.indexOf("THEN 'Diamond'") < sql.indexOf('ELSE COALESCE(u.reward_tier'));
  // It only ever holds a player down: at the start of a month, when they are Bronze, it waits.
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

test('a Welcome Month tier is kept at least two weeks, to the end of a month', () => {
  assert.equal(keptThroughMonth('2027-02-01 00:00:00'), '2027-02', 'last day January 31');
  assert.equal(keptThroughMonth('2027-02-02 00:00:00'), '2027-02', 'last day February 1');
  assert.equal(keptThroughMonth('2027-01-31 00:00:00'), '2027-02', 'last day January 30');
  assert.equal(keptThroughMonth('2027-01-10 00:00:00'), '2027-01');
  assert.equal(keptThroughMonth('2027-12-20 00:00:00'), '2028-01');
});

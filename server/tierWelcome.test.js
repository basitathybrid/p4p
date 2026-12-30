const test = require('node:test');
const assert = require('node:assert/strict');
const { shownTierSql, earnedTierSql, easternMidnightUtc, nameOf, liftedTier, seenTier, validateEndDate, validateStartDate } = require('./tierWelcome');
const { easternDateString, addDays } = require('./easternTime');
const { currentPeriod, walkPeriods, newDaysMessage } = require('./tierPeriod');

test('a hand-set tier wins, then the welcome month, then the earned tier', () => {
  // Set down it holds the player (LEAST); set up it lifts them, like the free tier (GREATEST).
  assert.match(shownTierSql('u'), /^ELT\(LEAST\(COALESCE\(CASE WHEN u\.tier_override_up = 0 THEN u\.tier_override \+ 0 END, 4\), GREATEST\(GREATEST\(/);
  assert.match(earnedTierSql(''), /GREATEST\(COALESCE\(reward_tier \+ 0, 1\), COALESCE\(CASE WHEN tier_override_up = 1 THEN tier_override \+ 0 END, 1\)\)/);
  assert.deepEqual([seenTier('Bronze', null, 'Gold', true), seenTier('Diamond', null, 'Gold', true), seenTier('Bronze', 'Diamond', 'Gold', true)], ['Gold', 'Diamond', 'Diamond'], 'up: at least that tier');
  assert.deepEqual([seenTier('Gold', 'Diamond', 'Silver'), seenTier('Bronze', null, 'Silver'), seenTier('Gold', null)], ['Silver', 'Bronze', 'Gold'], 'down: at most that tier');
  assert.deepEqual([liftedTier('Bronze', 'Silver'), liftedTier('Gold', 'Silver'), liftedTier('Silver', null)], ['Silver', 'Gold', 'Silver']);
});

test('it is named after its tier and length; Diamond for a month is the Diamond Welcome Month', () => {
  const names = [['Silver', 1], ['Silver', 7], ['Gold', 30], ['Gold', 60], ['Diamond', 5], ['Diamond', 30]];
  assert.deepEqual(names.map(([tier, days]) => nameOf(tier, days)), ['Silver Day', 'Silver Days', 'Gold Month', 'Gold Months', 'Diamond Days', 'Diamond Welcome Month']);
});

test('the month ends at midnight Eastern, winter and summer', () => {
  assert.equal(easternMidnightUtc('2027-01-10').toISOString(), '2027-01-10T05:00:00.000Z');
  assert.equal(easternMidnightUtc('2027-07-10').toISOString(), '2027-07-10T04:00:00.000Z');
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

const thresholds = [['Bronze', 0], ['Silver', 500], ['Gold', 1000], ['Diamond', 2000]].map(([name, minimum]) => ({ name, minimum }));
// Only what had been deposited by then.
const at = (deposits, today, more = {}) => currentPeriod(deposits.filter((deposit) => deposit.at.slice(0, 10) <= today), { thresholds, today, ...more });
const short = ({ tier, volume, renew, ends }) => [tier, volume, renew, ends];
const freeMonth = (from, endsOn, to = `${addDays(endsOn, 1)} 00:00:00`) => ({ tier: 'Diamond', restarts: true, from, to, endsOn });

test("Damian's example: nothing for 29 days, $5,000 on day 30, Diamond for 30 days more", () => {
  const freeDays = [freeMonth('2027-01-01 00:00:00', '2027-01-30')];
  const deposits = [on('2027-01-30', 5000)];
  assert.deepEqual(short(at([], '2027-01-29', { freeDays })), ['Bronze', 0, 0, '2027-01-30'], 'earned so far, under the free Diamond');
  assert.deepEqual(short(at(deposits, '2027-01-31', { freeDays })), ['Diamond', 0, 0, '2027-03-01']);
  assert.equal(at(deposits, '2027-03-01', { freeDays }).tier, 'Diamond', 'the 30th day');
  assert.equal(at(deposits, '2027-03-02', { freeDays }).tier, 'Bronze');
  // His table: $5,000, $5,000, then $1,000.
  const table = [...deposits, on('2027-02-10', 5000), on('2027-03-10', 1000)];
  assert.deepEqual(short(at(table, '2027-03-02', { freeDays })).slice(0, 2), ['Diamond', 0], 'renewed');
  assert.deepEqual(short(at(table, '2027-03-31', { freeDays })), ['Diamond', 1000, 1000, '2027-03-31'], 'Diamond until it expires');
  assert.deepEqual(short(at(table, '2027-04-01', { freeDays })), ['Gold', 0, 0, '2027-04-30'], 'then the tier of the $1,000');
});

test('without a free month: a tier lasts 30 days from the day it is reached', () => {
  const deposits = [on('2027-01-01', 5), on('2027-01-30', 5000)];
  assert.deepEqual(short(at(deposits, '2027-01-30')), ['Diamond', 5005, 0, '2027-02-28']);
  assert.equal(at(deposits, '2027-02-28').tier, 'Diamond');
  assert.deepEqual(at(deposits, '2027-03-01'), { tier: 'Bronze', volume: 0, renew: 0, from: null, ends: null, countingFrom: null });
});

test('deposits add up while climbing, and each tier starts 30 new days', () => {
  const deposits = [on('2027-01-01', 500), on('2027-01-20', 500), on('2027-02-10', 1000)];
  assert.deepEqual(short(at(deposits.slice(0, 1), '2027-01-01')), ['Silver', 500, 0, '2027-01-30']);
  assert.deepEqual(short(at(deposits.slice(0, 2), '2027-01-20')), ['Gold', 1000, 0, '2027-02-18'], 'Gold for 30 unless they hit Diamond');
  assert.deepEqual(short(at(deposits, '2027-02-10')), ['Diamond', 2000, 0, '2027-03-11'], 'then Diamond from that day for 30');
});

test('only new deposits keep a tier, and each counts for one period', () => {
  const gold = on('2027-01-01', 1000);
  assert.equal(at([gold], '2027-01-31').tier, 'Bronze', 'what earned it does not renew it');
  assert.deepEqual(short(at([gold, on('2027-01-15', 600)], '2027-01-31')), ['Silver', 0, 0, '2027-03-01'], 'less: down, but only now');
  assert.equal(at([gold, on('2027-01-15', 600)], '2027-01-30').tier, 'Gold');
  // In the next days $1,400 is not enough for Diamond, although $600 came shortly before.
  const later = [gold, on('2027-01-15', 600), on('2027-02-05', 1400)];
  assert.deepEqual(short(at(later, '2027-02-05')), ['Gold', 1400, 0, '2027-03-06']);
  assert.equal(at([...later, on('2027-02-06', 600)], '2027-02-06').tier, 'Diamond');
  // Many periods in a row, without anybody looking in between.
  const steady = Array.from({ length: 6 }, (_, month) => on(addDays('2027-01-01', month * 30), 2000));
  assert.equal(at(steady, '2027-06-20').tier, 'Diamond');
  assert.equal(at(steady, '2027-07-01').tier, 'Bronze');
});

test('Bronze starts again after its 30 days, with the next deposit', () => {
  const deposits = [on('2027-01-01', 400), on('2027-01-31', 100), on('2027-02-10', 200)];
  assert.deepEqual(short(at(deposits, '2027-01-30')), ['Bronze', 400, 400, '2027-01-30']);
  assert.deepEqual(short(at(deposits.slice(0, 1), '2027-01-31')), ['Bronze', 0, 0, null]);
  assert.deepEqual(short(at(deposits, '2027-02-10')), ['Bronze', 300, 300, '2027-03-01']);
  assert.equal(at([on('2026-12-15', 1)], '2026-12-15').ends, '2027-01-13', 'over New Year');
  assert.deepEqual(short(at([on('2027-01-01', 0.1), on('2027-01-02', 0.2)], '2027-01-02')).slice(0, 2), ['Bronze', 0.3]);
});

test('the free month starts a player from $0; one that only lifts changes nothing', () => {
  const freeDays = [freeMonth('2027-01-05 09:00:00', '2027-02-03')];
  const before = on('2027-01-02', 1500);
  assert.deepEqual(short(at([before], '2027-01-05', { freeDays })), ['Bronze', 0, 0, '2027-02-03']);
  assert.deepEqual(short(at([before, on('2027-01-06', 700)], '2027-02-04', { freeDays })), ['Silver', 0, 0, '2027-03-05']);
  assert.deepEqual(short(at([before], '2027-01-05', { freeDays: [{ ...freeDays[0], tier: 'Silver', restarts: false }] })), ['Gold', 1500, 0, '2027-01-31']);
  // Stopped by hand on January 10: the next 30 days begin the day after.
  const stopped = [freeMonth('2027-01-05 09:00:00', '2027-01-10', '2027-01-10 15:00:00')];
  assert.deepEqual(short(at([on('2027-01-06', 700)], '2027-01-10', { freeDays: stopped })), ['Silver', 700, 700, '2027-01-10']);
  assert.deepEqual(short(at([on('2027-01-06', 700)], '2027-01-11', { freeDays: stopped })), ['Silver', 0, 0, '2027-02-09']);
  // Long after it, an old free month still gives the same answer.
  assert.equal(at([on('2027-05-01', 500)], '2027-05-02', { freeDays }).ends, '2027-05-30');
});

test('a new length counts from the next period, and the one a player is in stays', () => {
  const lengths = [{ at: '2027-01-10 09:00:00', days: 60 }, { at: '2027-06-01 09:00:00', days: 14 }];
  const deposits = [on('2027-01-01', 100), on('2027-01-20', 100), on('2027-01-31', 50), on('2027-06-01', 5)];
  const steps = thresholds.map(({ name, minimum }) => ({ tier: name, minimum }));
  const ends = walkPeriods(deposits, { lengths, stepsOf: () => steps }).rows.map((row) => row.period.ends);
  assert.deepEqual(ends, ['2027-01-30', '2027-01-30', '2027-03-31', '2027-06-14']);
});

test('what a player reads when their days are over', () => {
  const now = { now: '2027-02-10 00:00:30', days: 30 };
  const row = (more) => ({ previousTier: 'Gold', tier: 'Gold', override: null, previousEnds: '2027-02-09', ends: '2027-03-11', freeDays: [], ...more });
  assert.equal(newDaysMessage(row(), now).title, 'You stay Gold');
  assert.match(newDaysMessage(row({ tier: 'Silver' }), now).text, /earned Silver: you keep it until Mar 11/);
  assert.match(newDaysMessage(row({ tier: 'Bronze', ends: null }), now).text, /^You are now Bronze and your deposits start again from \$0/);
  assert.equal(newDaysMessage(row({ previousTier: 'Bronze', tier: 'Bronze' }), now), null);
  assert.equal(newDaysMessage(row({ override: 'Bronze', tier: 'Silver' }), now), null, 'held down by hand');
  assert.equal(newDaysMessage(row({ override: 'Diamond', up: true, tier: 'Bronze' }), now), null, 'moved up by hand: they still see Diamond');
  assert.match(newDaysMessage(row({ override: 'Silver', up: true, tier: 'Bronze' }), now).text, /^You are now Silver/);
  const silver = { tier: 'Silver', restarts: false, from: '2027-02-01 00:00:00', to: '2027-03-03 00:00:00', endsOn: '2027-03-02' };
  assert.match(newDaysMessage(row({ tier: 'Bronze', freeDays: [silver] }), now).text, /^You are now Silver/);
  assert.equal(newDaysMessage(row({ freeDays: [freeMonth('2027-01-11 00:00:00', '2027-02-09')] }), now), null, 'that has its own message');
});

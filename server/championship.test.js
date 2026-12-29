const test = require('node:test');
const assert = require('node:assert/strict');
const { readRules, shortName, referralStage, standings } = require('./championship');
const { DEFAULTS, contestState, contestTimes } = require('./championshipState');

const DAY = 86400000;
const { startsAt, endsAt } = contestTimes(DEFAULTS);
const [start, end] = [Date.parse(startsAt), Date.parse(endsAt)];
const days = (...list) => list.map((day) => start + day * DAY);
const row = (changes) => ({ id: 1, phone: 'a', name: 'Mike Johnson', friendName: 'F', friendPhone: 'f', blocked: false, out: false, isNew: true, status: 'approved', approvedAt: start, logins: days(0, 1, 2, 3, 4), ...changes });

test('the contest runs from Jan 1 12:00 AM to Jan 30 11:59 PM Eastern', () => {
  assert.equal(startsAt, '2027-01-01T00:00:00-05:00');
  assert.equal(endsAt, '2027-01-31T00:00:00-05:00');
  assert.equal(contestState(DEFAULTS, new Date(start - 1000)), 'soon');
  assert.equal(contestState(DEFAULTS, new Date(end - 1000)), 'on');
  assert.equal(contestState(DEFAULTS, new Date(end)), 'over');
});

test('a referral qualifies on the fifth day, once approved', () => {
  const stage = (changes) => referralStage(row(changes), DEFAULTS, end);
  assert.deepEqual(stage(), { stage: 'qualified', at: start + 4 * DAY });
  assert.deepEqual(stage({ approvedAt: start + 9 * DAY }), { stage: 'qualified', at: start + 9 * DAY });
  assert.equal(stage({ logins: days(0, 1, 2, 3) }).stage, 'active');
  assert.equal(stage({ status: 'pending_review' }).stage, 'waiting');
  assert.equal(stage({ approvedAt: end + 1 }).stage, 'waiting');
  assert.equal(stage({ status: 'rejected' }).stage, 'not_approved');
  assert.equal(stage({ isNew: false }).stage, 'not_new');
  assert.equal(stage({ blocked: true }).stage, 'blocked');
  assert.equal(stage({ out: true }).stage, 'removed');
});

test('a tie goes to whoever reached the number first; a player taken out has no rank', () => {
  const list = standings([
    row({ id: 1, phone: 'late', logins: days(5, 6, 7, 8, 9) }), row({ id: 2, phone: 'early' }),
    row({ id: 3, phone: 'out' }), row({ id: 4, phone: 'out' }), row({ id: 5, phone: 'none', logins: [] }),
  ], DEFAULTS, end, new Set(['out']));
  assert.deepEqual(list.map((player) => [player.phone, player.rank, player.qualified, player.pending]), [['early', 1, 1, 0], ['late', 2, 1, 0], ['none', null, 0, 1], ['out', null, 2, 0]]);
});

test('names and settings', () => {
  assert.equal(shortName('Mike  Lee johnson'), 'Mike J.');
  assert.equal(shortName('Rosa'), 'Rosa');
  assert.deepEqual(readRules(DEFAULTS).rules, DEFAULTS);
  for (const bad of [{ start: '2027-02-31' }, { end: '2026-01-01' }, { loginDays: 31 }, { loginDays: 2.5 }, { minReferrals: 0 }, { end: '2028-01-01' }]) assert.ok(readRules({ ...DEFAULTS, ...bad }).error, JSON.stringify(bad));
});

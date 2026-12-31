const test = require('node:test');
const assert = require('node:assert/strict');
const { decide } = require('./disableRule');
const { eventKeyFor, messageFor } = require('./disabledAccounts');

const now = new Date('2026-12-31T12:00:00Z');
const on = (account) => decide({ ruleOn: true, lastLoad: null, countsFrom: null, openedAt: null, ...account }, now);

test('the 30 days start at the last load, the sign-up or the opening by hand, whichever is latest', () => {
  assert.equal(on({ lastLoad: '2026-12-01T12:00:01Z', countsFrom: '2026-01-01T00:00:00Z' }).disabled, false);
  assert.equal(on({ lastLoad: '2026-12-01T12:00:00Z', countsFrom: '2026-01-01T00:00:00Z' }).disabled, true);
  assert.equal(on({ countsFrom: '2026-12-02T00:00:00Z' }).disabled, false);
  assert.equal(on({ countsFrom: '2026-11-02T00:00:00Z' }).disabled, true);
  assert.equal(on({ countsFrom: '2026-11-02T00:00:00Z', openedAt: '2026-12-30T00:00:00Z' }).disabled, false);
  assert.deepEqual(on({ ruleOn: false, countsFrom: '2026-01-01T00:00:00Z' }), { disabled: false, disablesAt: null, lastLoadAt: null });
  assert.equal(on({}).disabled, false);
});

test('nobody new is disabled while PayFe cannot be asked', () => {
  const ago = (hours) => new Date(now.getTime() - hours * 3600000).toISOString();
  const signedUp = (hours) => ago(30 * 24 + hours);
  assert.equal(on({ countsFrom: signedUp(2), seenUntil: ago(0.1) }).disabled, true);
  assert.equal(on({ countsFrom: signedUp(2), seenUntil: ago(5) }).disabled, false);
  assert.equal(on({ countsFrom: signedUp(9), seenUntil: ago(5) }).disabled, true, 'who was disabled before that stays so');
  assert.equal(on({ countsFrom: signedUp(2), seenUntil: null }).disabled, true);
});

test('the player is warned 7 days and 1 day before, and told when it happens', () => {
  const ends = (disablesAt) => messageFor({ disablesAt, disabled: Date.parse(disablesAt) <= now.getTime() }, 'Test Room', now);
  assert.equal(ends('2027-01-08T12:00:00Z'), null);
  assert.deepEqual([ends('2027-01-07T12:00:00Z').stage, ends('2027-01-07T12:00:00Z').title], ['7', 'Load within 7 days to keep your account']);
  assert.match(ends('2027-01-07T12:00:00Z').message, /Test Room account is disabled on Jan 7, 7:00 AM ET/);
  assert.deepEqual([ends('2027-01-01T12:00:00Z').stage, ends('2027-01-01T12:00:00Z').title], ['1', 'Load today to keep your account']);
  assert.equal(ends('2026-12-31T12:00:00Z').stage, 'off');
  assert.equal(messageFor({ disablesAt: '2026-12-31T12:00:00Z', disabled: false }, 'Test Room', now), null, 'not while PayFe cannot be asked');
  assert.equal(messageFor({ disablesAt: null }, 'Test Room', now), null);
  assert.notEqual(eventKeyFor(1, { disablesAt: '2027-01-01T12:00:00Z' }, '7'), eventKeyFor(1, { disablesAt: '2027-02-01T12:00:00Z' }, '7'));
});

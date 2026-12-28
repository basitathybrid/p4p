const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_CLAIM_DAY, claimWindow, isClaimDay } = require('./claimDay');

const at = (iso, day = 1) => claimWindow(day, new Date(iso));

test('Monday runs from 5 AM Eastern to Tuesday 5 AM', () => {
  assert.equal(at('2026-12-28T09:59:59Z').open, false, 'Monday 4:59:59 AM');
  assert.equal(at('2026-12-28T09:59:59Z').opensAt, '2026-12-28T10:00:00.000Z');
  assert.deepEqual(at('2026-12-28T10:00:00Z'), { day: 1, open: true, opensAt: '2027-01-04T10:00:00.000Z', closesAt: '2026-12-29T10:00:00.000Z' });
  assert.equal(at('2026-12-29T09:59:59Z').open, true, 'Tuesday 4:59:59 AM');
  assert.equal(at('2026-12-29T10:00:00Z').open, false);
  assert.equal(at('2026-12-29T10:00:00Z').opensAt, '2027-01-04T10:00:00.000Z');
});

test('it stays 5 AM when the clocks change', () => {
  assert.equal(at('2027-03-13T12:00:00Z').opensAt, '2027-03-15T09:00:00.000Z');
  assert.equal(at('2027-11-06T12:00:00Z').opensAt, '2027-11-08T10:00:00.000Z');
});

test('another day, or every day', () => {
  assert.equal(DEFAULT_CLAIM_DAY, null, 'every day until staff choose one');
  assert.equal(at('2026-12-28T12:00:00Z', 0).opensAt, '2027-01-03T10:00:00.000Z');
  assert.equal(at('2026-12-30T12:00:00Z', null).open, true);
  assert.deepEqual([null, 0, 6, 7, -1, 1.5, '1', undefined].map(isClaimDay), [true, true, true, false, false, false, false, false]);
});

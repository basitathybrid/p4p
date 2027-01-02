const test = require('node:test');
const assert = require('node:assert/strict');
const { closedHours } = require('./requestHours');

test('no requests from 10 PM to 10 AM on Fridays and Saturdays, US Eastern', () => {
  const at = (iso) => {
    const now = new Date(iso);
    const { from, until } = closedHours(now);
    return [Date.parse(from) <= now.getTime(), from, until];
  };
  const friday = ['2027-01-01T22:00:00-05:00', '2027-01-02T10:00:00-05:00'];
  const saturday = ['2027-01-02T22:00:00-05:00', '2027-01-03T10:00:00-05:00'];
  const nextFriday = ['2027-01-08T22:00:00-05:00', '2027-01-09T10:00:00-05:00'];
  for (const [iso, closed, night] of [
    ['2027-01-01T21:59:59-05:00', false, friday], ['2027-01-01T22:00:00-05:00', true, friday],
    ['2027-01-02T00:30:00-05:00', true, friday], ['2027-01-02T09:59:59-05:00', true, friday],
    ['2027-01-02T10:00:00-05:00', false, saturday], ['2027-01-02T22:00:00-05:00', true, saturday],
    ['2027-01-03T09:59:59-05:00', true, saturday], ['2027-01-03T10:00:00-05:00', false, nextFriday],
    ['2027-01-03T23:00:00-05:00', false, nextFriday], ['2027-01-07T23:00:00-05:00', false, nextFriday],
  ]) assert.deepEqual(at(iso), [closed, ...night], iso);
  // The night the clocks change still ends at 10 AM.
  assert.deepEqual(at('2027-03-14T09:30:00-04:00'), [true, '2027-03-13T22:00:00-05:00', '2027-03-14T10:00:00-04:00']);
  assert.match(closedHours(new Date('2027-01-02T03:00:00Z')).message, /again on Saturday at 10 AM/);
  assert.match(closedHours(new Date('2027-01-03T05:00:00Z')).message, /24 hours a day from Sunday at 10 AM/);
});

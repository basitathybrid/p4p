const test = require('node:test');
const assert = require('node:assert/strict');
const { currentPhone } = require('./movedPhones');

const changes = [
  { oldPhone: 'A', newPhone: 'B', changedAt: '2026-01-01 00:00:00' },
  { oldPhone: 'B', newPhone: 'C', changedAt: '2026-02-05 00:00:00' },
];

test('A deposit under the old number goes to the new one, for 30 days after the change', () => {
  assert.equal(currentPhone(changes.slice(0, 1), 'A', '2025-12-20 10:00:00'), 'B');
  assert.equal(currentPhone(changes.slice(0, 1), 'A', '2026-01-30 23:00:00'), 'B');
  assert.equal(currentPhone(changes.slice(0, 1), 'A', '2026-01-31 00:00:01'), 'A', 'someone else may have the number now');
  assert.equal(currentPhone(changes, 'X', '2026-01-02 00:00:00'), 'X');
});

test('Two changes are followed in order, and going back does not go round in circles', () => {
  assert.equal(currentPhone(changes, 'A', '2026-01-02 00:00:00'), 'C');
  const back = [...changes.slice(0, 1), { oldPhone: 'B', newPhone: 'A', changedAt: '2026-02-05 00:00:00' }];
  assert.equal(currentPhone(back, 'A', '2026-01-02 00:00:00'), 'A');
  assert.equal(currentPhone(back, 'B', '2026-02-06 00:00:00'), 'A');
  assert.equal(currentPhone(back, 'A', '2026-02-06 00:00:00'), 'A');
});

test('A deposit never goes to an account that is gone', () => {
  const [first, second] = changes;
  assert.equal(currentPhone([{ ...first, there: 0 }], 'A', '2026-01-02 00:00:00'), 'A');
  assert.equal(currentPhone([{ ...first, there: 0 }, { ...second, there: 1 }], 'A', '2026-01-02 00:00:00'), 'C', 'B only moved on');
  assert.equal(currentPhone([{ ...first, there: 1 }], 'A', '2026-01-02 00:00:00'), 'B');
});

test('A deposit made after somebody signed up with its number is theirs, whatever happened before', () => {
  for (const there of [0, 1]) {
    const back = [{ ...changes[0], there, backSince: '2026-01-03 12:00:00' }];
    assert.equal(currentPhone(back, 'A', '2026-01-03 12:00:00'), 'A');
    assert.equal(currentPhone(back, 'A', '2026-01-03 11:59:59'), there ? 'B' : 'A', 'before that it is still the first player\'s');
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { depositDays, transactionWhere } = require('./transactionFilters');

test('no filters still keeps to the game room, and to money sent and received', () => {
  assert.deepEqual(transactionWhere({}, 2), { sql: "t.game_room_id = ? AND t.transaction_type IN ('send', 'receive')", params: [2] });
  for (const type of ['buy', 'sell']) assert.ok(transactionWhere({ type }, 1).error, type);
});

test('search looks at name and transaction ID, and at phones only for a phone-like search', () => {
  assert.deepEqual(transactionWhere({ search: 'ABC-1' }, 1).params, [1, '%ABC-1%', '%ABC-1%']);
  const phone = transactionWhere({ search: '(919) 555-0147' }, 1);
  assert.match(phone.sql, /t\.phone LIKE \?/);
  assert.equal(phone.params.at(-1), '%9195550147%');
  assert.equal(transactionWhere({ search: '50%_a' }, 1).params[1], '%50\\%\\_a%');
});

test('type, status and Eastern dates are combined', () => {
  const { sql, params } = transactionWhere({ type: 'send', status: 'failed', dateFrom: '2026-12-01', dateTo: '2026-12-22' }, 1);
  assert.match(sql, /transaction_datetime < \? \+ INTERVAL 1 DAY/);
  assert.deepEqual(params, [1, 'send', ['failed', 'reject', 'rejected', 'expired', 'cancelled', 'canceled'], '2026-12-01 00:00:00', '2026-12-22 00:00:00']);
});

test('filters that make no sense are refused', () => {
  for (const query of [{ type: 'x' }, { status: 'toString' }, { dateFrom: '2026-02-30' }, { dateFrom: '2026-12-02', dateTo: '2026-12-01' }]) {
    assert.ok(transactionWhere(query, 1).error, JSON.stringify(query));
  }
});

test('the deposit total is for the chosen dates, and for today when none are chosen', () => {
  const today = '2026-12-30';
  assert.deepEqual(depositDays({}, today), { from: today, to: today });
  assert.deepEqual(depositDays({ dateFrom: '', dateTo: ' ', search: 'Ann' }, today), { from: today, to: today });
  assert.deepEqual(depositDays({ dateFrom: '2026-12-15', dateTo: '2026-12-15' }, today), { from: '2026-12-15', to: '2026-12-15' });
  assert.deepEqual(depositDays({ dateFrom: '2026-12-15' }, today), { from: '2026-12-15', to: null });
  assert.deepEqual(depositDays({ dateTo: '2026-12-15' }, today), { from: null, to: '2026-12-15' });
});

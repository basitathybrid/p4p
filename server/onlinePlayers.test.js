const test = require('node:test');
const assert = require('node:assert/strict');
const { AWAY_MS, makeOnline } = require('./onlinePlayers');

const phones = (list) => list.map((player) => player.phone);

test('a player is online while the app keeps asking, and gone a little after it stops', () => {
  const online = makeOnline();
  online.seen('1', 1, 0);
  online.seen('1', 1, 30000);
  assert.deepEqual(online.list([1], 30000 + AWAY_MS), [{ phone: '1', roomId: 1, since: 0, seenAt: 30000 }]);
  assert.deepEqual(online.list([1], 30001 + AWAY_MS), []);
  online.seen('1', 1, 500000); // back later: the time starts again
  assert.equal(online.list([1], 500000)[0].since, 500000);
});

test('each room has its own players, the longest there first', () => {
  const online = makeOnline();
  online.seen('2', 1, 1000);
  online.seen('1', '1', 2000);
  online.seen('1', 2, 3000);
  online.seen('', 1, 3000);
  online.seen('3', null, 3000);
  assert.deepEqual(phones(online.list([1], 4000)), ['2', '1']);
  assert.deepEqual(phones(online.list([2], 4000)), ['1']);
  assert.equal(online.list([1, 2], 4000).length, 3);
});

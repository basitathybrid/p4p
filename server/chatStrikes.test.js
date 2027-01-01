const test = require('node:test');
const assert = require('node:assert/strict');
const { makePresence, AWAY_MS, START_MS } = require('./chatStrikes');

const MIN = 60 * 1000;
const names = (list) => list.map((person) => person.name);

test('only people who had the messenger open the whole wait are there, each in their own room', () => {
  const online = makePresence(0);
  const t = 60 * MIN;
  online.enter({ id: 1, roomId: 1, name: 'Early' }, t);
  online.enter({ id: 2, roomId: 1, name: 'Late' }, t + 2 * MIN);
  online.enter({ id: 3, roomId: 2, name: 'Other room' }, t);
  assert.deepEqual(names(online.there(1, t + MIN, t + 6 * MIN)), ['Early']);
  assert.deepEqual(names(online.there(1, t + 2 * MIN, t + 7 * MIN)), ['Early', 'Late']);
});

test('a page that reconnects stays online, one that is closed for over a minute does not', () => {
  const online = makePresence(0);
  const t = 60 * MIN;
  const leave = online.enter({ id: 1, roomId: 1, name: 'A' }, t);
  leave(t + MIN);
  leave(t + MIN); // the same connection closes only once
  online.enter({ id: 1, roomId: 1, name: 'A' }, t + MIN + 5000)(t + 2 * MIN);
  assert.equal(online.there(1, t, t + 2 * MIN + AWAY_MS).length, 1);
  assert.equal(online.there(1, t, t + 2 * MIN + AWAY_MS + 1).length, 0);
  online.enter({ id: 1, roomId: 1, name: 'A' }, t + 10 * MIN);
  assert.equal(online.there(1, t + 9 * MIN, t + 14 * MIN).length, 0);
});

test('two open pages are one person, online until the last one closes', () => {
  const online = makePresence(0);
  const t = 60 * MIN;
  const [first, second] = [online.enter({ id: 1, roomId: 1, name: 'A' }, t), online.enter({ id: '1', roomId: 1, name: 'A' }, t + MIN)];
  first(t + 2 * MIN);
  assert.equal(online.there(1, t, t + 20 * MIN).length, 1);
  second(t + 20 * MIN);
  assert.equal(online.there(1, t, t + 22 * MIN).length, 0);
});

test('after a start of the server, a messenger that connects again counts from the start', () => {
  const online = makePresence(1000 * MIN);
  online.enter({ id: 1, roomId: 1, name: 'A' }, 1000 * MIN + START_MS - 1);
  online.enter({ id: 2, roomId: 1, name: 'B' }, 1000 * MIN + START_MS + 1);
  assert.deepEqual(names(online.there(1, 1000 * MIN, 1006 * MIN)), ['A']);
});

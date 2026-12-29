const test = require('node:test');
const assert = require('node:assert/strict');
const { changedRoom, markOf, moveMark } = require('./roomChanges');

const saved = (changes) => changedRoom({ method: 'PUT', url: '/api/promos/happy_hour', status: 200, role: 'supervisor', gameRoomId: 1, ...changes });

test('what staff save moves the mark of their room', () => {
  assert.equal(saved(), 1);
  assert.equal(saved({ role: 'basic', gameRoomId: 4 }), 4);
  assert.equal(saved({ url: '/api/features/rooms/3?x=1' }), 'all');
  for (const nothing of [{ method: 'GET' }, { status: 409 }, { role: 'customer' }, { role: undefined }, { url: '/api/support/conversations/7/messages' }, { url: '/api/supervisor/notifications/read-all' }]) assert.equal(saved(nothing), null);
});

test('a room sees its own changes and those for all rooms, not those of another room', () => {
  const [one, two] = [markOf(101), markOf(102)];
  moveMark(101);
  assert.notEqual(markOf(101), one);
  assert.equal(markOf(102), two);
  moveMark(null);
  assert.equal(markOf(102), two);
  moveMark('all');
  assert.notEqual(markOf(102), two);
});

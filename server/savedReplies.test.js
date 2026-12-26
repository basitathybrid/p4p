const test = require('node:test');
const assert = require('node:assert/strict');
const { readReply } = require('./savedReplies');

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]).toString('base64');

test('a saved reply is cleaned and checked', () => {
  assert.deepEqual(readReply({ title: '  How  to pay ', shortcut: '/Pay', body: ' Hi {first name}!\r\nSend it here. ' }), { reply: { title: 'How to pay', shortcut: 'pay', body: 'Hi {first name}!\nSend it here.' } });
  assert.equal(readReply({ title: 'A', body: 'B' }).reply.shortcut, null);
  assert.equal(readReply({ title: 'A', body: 'B', image: null }).reply.image, null);
  assert.equal(readReply({ title: 'A', body: 'B', image: { type: 'image/png', data: PNG } }).reply.image.type, 'image/png');
  for (const wrong of [null, {}, { title: 'A' }, { body: 'B' }, { title: 'x'.repeat(61), body: 'B' }, { title: 'A', body: 'x'.repeat(3001) }, { title: 'A', body: 'B', shortcut: 'two words' },
    { title: 'A', body: 'B', shortcut: 'x'.repeat(26) }, { title: 'A', body: 'B', image: { type: 'image/jpeg', data: PNG } }, { title: 'A', body: 'B', image: { type: 'constructor', data: PNG } }, { title: 'A', body: 'B', image: {} }]) {
    assert.ok(readReply(wrong).error, JSON.stringify(wrong)?.slice(0, 80));
  }
});

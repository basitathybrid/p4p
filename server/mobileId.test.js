const test = require('node:test');
const assert = require('node:assert/strict');
const { readClaimMobileId, sameMobileId } = require('./mobileId');

const read = (value) => readClaimMobileId(value, { roomCode: '6326749', phone: '12125550199' });

test('a claim never goes through without a Mobile ID', () => {
  for (const value of [undefined, null, '', '   ', '\u200b', '--', '.', 'M-123-45', 'x'.repeat(65)]) assert.ok(read(value).problem, String(value));
});
test('the game room ID and the phone number are not a Mobile ID', () => {
  assert.match(read('6326749').problem, /game room ID/);
  assert.match(read('(212) 555-0199').problem, /phone number/);
});
test('the number is saved one way, a name as it was typed', () => {
  for (const value of ['M-665-778-889', 'm665778889', ' 665 778 889 ']) assert.equal(read(value).mobileId, 'M-665-778-889');
  assert.equal(read('King Rosa 7!').mobileId, 'King Rosa 7!');
  assert.equal(read('4455').mobileId, '4455');
  assert.equal(sameMobileId('m 665 778 889', 'M-665-778-889'), true);
});

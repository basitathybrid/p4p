const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanNickname, nicknameProblem } = require('./loungeNickname');

test('nicknames people would choose are fine', () => {
  for (const name of ['Lucky', 'Lady Luck 7', 'king_of.spins', "D'Angelo", 'José', 'أحمد', 'Stafford', 'Badminton Fan', 'x-ray99']) {
    assert.equal(nicknameProblem(cleanNickname(name)), null, name);
  }
  assert.equal(cleanNickname('  Lady   Luck '), 'Lady Luck');
  assert.equal(cleanNickname(null), '');
});

test('too short or long, odd signs, numbers to call and staff names are refused', () => {
  for (const name of ['ab', 'a'.repeat(21), '777', '<b>Hi</b>', 'a\u200bbc', 'Lucky 😀', '.dot', 'call 2125550601', 'M-555-010-222', 'Admin', 'support team', 'Play 4 Perks', 'Admin1', 'www/x.com']) {
    assert.ok(nicknameProblem(cleanNickname(name)), name);
  }
});

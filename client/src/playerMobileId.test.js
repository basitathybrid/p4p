import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanMobileId, mobileIdProblem } from './playerMobileId.js'

test('the number is accepted however it is typed, and saved one way', () => {
  for (const typed of ['M-665-778-889', 'm-665-778-889', ' M665778889 ', '665778889', 'M 665 778 889']) {
    assert.equal(mobileIdProblem(typed), '', typed)
    assert.equal(cleanMobileId(typed), 'M-665-778-889', typed)
  }
})

test('a name the player changed it to is accepted as typed', () => {
  for (const name of ['LuckyJoe', 'Lucky Joe', 'lucky_joe88', 'Mike', 'M-Dog', 'José', 'Big.T', '777Queen', '.', 'J.', '$$Queen$$', '!!!', '@big_mike', 'Lucky*Joe#1', "O'Neil", 'King👑', '李小龙', '777', 'M88', 'a/b\\c', '<Ace> & "Co"']) {
    assert.equal(mobileIdProblem(name), '', name)
    assert.equal(cleanMobileId(name), name)
  }
  assert.equal(cleanMobileId('  Lucky   Joe '), 'Lucky Joe')
})

test('a number with digits missing or too many is still caught', () => {
  for (const typed of ['M-665-778', 'M-665-778-88', 'M-665-778-8899', 'M 665 778', 'm-6']) assert.match(mobileIdProblem(typed), /not complete/, typed)
})

test('only empty and too long are refused', () => {
  assert.match(mobileIdProblem('   '), /Enter your player mobile ID/)
  assert.equal(mobileIdProblem('a'.repeat(64)), '')
  assert.match(mobileIdProblem('a'.repeat(65)), /up to 64/)
})

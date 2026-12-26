import test from 'node:test'
import assert from 'node:assert/strict'
import { nextScrolled } from './components/layout/useScrolled.js'

test('the players\' header shrinks after a little scrolling and grows back only at the top', () => {
  assert.equal(nextScrolled(false, 0), false)
  assert.equal(nextScrolled(false, 24), false)
  assert.equal(nextScrolled(false, 25), true)
  assert.equal(nextScrolled(true, 15), true)
  assert.equal(nextScrolled(true, 8), false)
  assert.equal(nextScrolled(false, -40), false)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { REVEAL, swipeEnd, swipeKind, swipeOffset } from './swipeRemove.js'

test('a sideways move is a swipe, an up or down move scrolls the page', () => {
  assert.equal(swipeKind(5, 3), null)
  assert.equal(swipeKind(20, 6), 'swipe')
  assert.equal(swipeKind(-20, 6), 'swipe')
  assert.equal(swipeKind(6, 20), 'scroll')
})

test('swiping right shows Remove, swiping back hides it', () => {
  assert.equal(swipeOffset(0, 60, true), 60)
  assert.equal(swipeOffset(0, -60, true), 0)
  assert.equal(swipeOffset(0, 900, true), REVEAL + 14)
  assert.deepEqual(swipeEnd(0, 30, true), { rest: 0, refused: false })
  assert.deepEqual(swipeEnd(0, 80, true), { rest: REVEAL, refused: false })
  assert.deepEqual(swipeEnd(REVEAL, -80, true), { rest: 0, refused: false })
})

test('a promo that is on never opens, and a real swipe says why', () => {
  assert.equal(swipeOffset(0, 900, false), 30)
  assert.deepEqual(swipeEnd(0, 20, false), { rest: 0, refused: false })
  assert.deepEqual(swipeEnd(0, 200, false), { rest: 0, refused: true })
})

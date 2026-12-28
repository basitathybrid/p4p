import test from 'node:test'
import assert from 'node:assert/strict'
import { isSwipeLeft } from './swipeLeft.js'

const from = { x: 300, y: 400, at: 0 }
test('a quick, level swipe to the left counts', () => {
  assert.equal(isSwipeLeft(from, { x: 150, y: 420, at: 250 }), true)
})
test('scrolling, a small move, a slow drag and a swipe to the right do not', () => {
  for (const to of [{ x: 180, y: 520, at: 250 }, { x: 240, y: 400, at: 100 }, { x: 100, y: 400, at: 1500 }, { x: 450, y: 400, at: 200 }]) {
    assert.equal(isSwipeLeft(from, to), false, JSON.stringify(to))
  }
})

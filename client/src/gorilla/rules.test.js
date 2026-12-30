import test from 'node:test'
import assert from 'node:assert/strict'
import { isOpening, mayPlay, sharpness, startPlace } from './rules.js'

test('not with less movement asked for, nor on a slow or saving connection', () => {
  assert.equal(mayPlay(), true)
  assert.equal(mayPlay({ connection: { effectiveType: '4g' } }), true)
  assert.equal(mayPlay({ still: true }), false)
  assert.equal(mayPlay({ connection: { effectiveType: '3g' } }), false)
  assert.equal(mayPlay({ connection: { effectiveType: '4g', saveData: true } }), false)
})

test('sharp on phones, and never too much to draw on big screens', () => {
  assert.equal(sharpness(390, 844, 3), 2.5)
  assert.ok(sharpness(1440, 900, 2) * 1440 * sharpness(1440, 900, 2) * 900 <= 2600001)
  assert.equal(sharpness(1366, 768, 1), 1)
})

test('he comes out of the logo, or the middle when it is out of sight', () => {
  assert.deepEqual(startPlace({ left: 40, top: 300, bottom: 356, width: 56, height: 56 }, 390, 844), { x: 40, y: 300, w: 56, h: 56 })
  assert.equal(startPlace({ left: 40, top: -100, bottom: -44, width: 56, height: 56 }, 390, 844).x, 165)
  assert.equal(startPlace(null, 1440, 900).w, 60)
})

test('opening the app: a new window or back after half an hour, not a page that loads again', () => {
  const now = Date.UTC(2026, 11, 30, 18)
  assert.equal(isOpening(null, now), true)
  assert.equal(isOpening(String(now - 5000), now), false)
  assert.equal(isOpening(String(now - 29 * 60000), now), false)
  assert.equal(isOpening(String(now - 30 * 60000), now), true)
})

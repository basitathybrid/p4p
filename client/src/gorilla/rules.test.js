import test from 'node:test'
import assert from 'node:assert/strict'
import { isDue, isOpened, mayPlay, sharpness, startPlace } from './rules.js'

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

test('an app that was left open: again after three hours', () => {
  const now = Date.UTC(2026, 11, 30, 18)
  const hours = (count) => String(now - count * 3600000)
  assert.equal(isDue(null, now), true)
  assert.equal(isDue(hours(0), now), false)
  assert.equal(isDue(hours(2.9), now), false)
  assert.equal(isDue(hours(3), now), true)
  assert.equal(isDue(hours(-5), now), true)
})

test('closed and opened again he always comes, but not when a page only loads again', () => {
  const now = Date.UTC(2026, 11, 30, 18)
  assert.equal(isOpened({ leftAt: null, wentBack: false }, now), true)
  assert.equal(isOpened({ leftAt: null, wentBack: true }, now), true)
  assert.equal(isOpened({ leftAt: String(now - 1500), wentBack: false }, now), false)
  assert.equal(isOpened({ leftAt: String(now - 60000), wentBack: false }, now), true)
  assert.equal(isOpened({ leftAt: String(now - 60000), wentBack: true }, now), false)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { bestFilm, kingPoints } from './bestFilm.js'

const screen = (width, height, density, answer) => {
  globalThis.window = { innerWidth: width, innerHeight: height, devicePixelRatio: density }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaCapabilities: { decodingInfo: answer } } })
}
const plays = async () => ({ supported: true, smooth: true })

test('a sharp phone, also on its side, needs more than 1080 points; a plain computer screen does not', () => {
  assert.ok(kingPoints(390, 844, 3) > 1080)
  assert.ok(kingPoints(812, 375, 3) > 1080)
  assert.ok(kingPoints(1440, 900, 1) < 1080)
})
test('the sharp film only where it is seen and played well', async () => {
  screen(390, 844, 3, plays); assert.equal(await bestFilm('sharp', 'plain'), 'sharp')
  screen(1440, 900, 1, plays); assert.equal(await bestFilm('sharp', 'plain'), 'plain')
  screen(390, 844, 3, async () => ({ supported: true, smooth: false })); assert.equal(await bestFilm('sharp', 'plain'), 'plain')
  screen(390, 844, 3, async () => { throw new TypeError('no') }); assert.equal(await bestFilm('sharp', 'plain'), 'plain')
})

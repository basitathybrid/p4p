import test from 'node:test'
import assert from 'node:assert/strict'
import { comeAgain, isDue, setSeen } from './seen.js'
import { mayPlay, playerMark, seenMark, sharpness, startPlace, today } from './rules.js'

const token = (payload, sign = 'x') => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sign}`

test('once a day for each player, by the US Eastern day', () => {
  const one = token({ phone: '12025550101', gameRoomId: 1, iat: 1 }, 'a')
  const again = token({ phone: '12025550101', gameRoomId: 1, iat: 2 }, 'b')
  const other = token({ phone: '12025550102', gameRoomId: 1, iat: 1 }, 'a')
  const evening = new Date('2026-12-31T04:30:00Z')
  assert.equal(today(evening), '2026-12-30')
  assert.equal(seenMark(one, evening), seenMark(again, evening))
  assert.notEqual(playerMark(one), playerMark(other))
  assert.notEqual(seenMark(one, evening), seenMark(one, new Date('2026-12-31T05:30:00Z')))
  assert.ok(!seenMark(one).includes('2025550101'))
  assert.ok(playerMark('not a token') && playerMark(null))
})

test('not with less movement asked for, nor on a slow or saving connection', () => {
  assert.equal(mayPlay(), true)
  assert.equal(mayPlay({ connection: { effectiveType: '4g' } }), true)
  assert.equal(mayPlay({ still: true }), false)
  assert.equal(mayPlay({ connection: { effectiveType: '3g' } }), false)
  assert.equal(mayPlay({ connection: { effectiveType: '4g', saveData: true } }), false)
})

test('sharp on phones, and never too much to draw on big screens', () => {
  assert.equal(sharpness(390, 844, 3), 2)
  assert.ok(sharpness(1440, 900, 2) * 1440 * sharpness(1440, 900, 2) * 900 <= 2600001)
  assert.equal(sharpness(1366, 768, 1), 1)
})

test('he comes out of the banner, or near the top when it is out of sight', () => {
  assert.deepEqual(startPlace({ left: 0, top: 60, bottom: 238, width: 390, height: 178 }, 390, 844), { x: 0, y: 60, w: 390, h: 178 })
  assert.equal(startPlace({ left: 0, top: -400, bottom: -222, width: 390, height: 178 }, 390, 844).y, 844 * .12)
  assert.equal(startPlace(null, 1440, 900).w, 700)
})

test('after a sign-in he comes again the same day, but not at the next visit', () => {
  const kept = new Map([['p4p_customer_token', token({ phone: '12025550101', gameRoomId: 1 })]])
  globalThis.window = { localStorage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) } }
  assert.equal(isDue(), true)
  setSeen()
  assert.equal(isDue(), false)
  comeAgain()
  assert.equal(isDue(), true)
  delete globalThis.window
})

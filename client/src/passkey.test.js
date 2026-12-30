import test from 'node:test'
import assert from 'node:assert/strict'
import { passLink, screenLink } from './perkPass.js'

// The addresses of the API come from the page.
globalThis.window ??= { location: { hostname: 'localhost' } }
const { deviceName, forgetSignedOut, isLater, opensByItself, passkeyProblem, quietProblem, signedOutByHand } = await import('./passkey.js')

test('the name of the device', () => {
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', touchPoints: 5 }), 'iPhone')
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', touchPoints: 5 }), 'iPad')
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', touchPoints: 0 }), 'Mac')
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)', touchPoints: 5 }), 'Android')
  assert.equal(deviceName({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', touchPoints: 10 }), 'Windows')
  assert.equal(deviceName({}), 'Computer')
})

test('"Not now" lasts a month', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.now()
  assert.equal(isLater(null, now), false)
  assert.equal(isLater(String(now - 29 * day), now), true)
  assert.equal(isLater(String(now - 31 * day), now), false)
})

test('problems in plain words', () => {
  assert.match(passkeyProblem({ name: 'NotAllowedError' }, 'sign-in'), /password first/)
  assert.match(passkeyProblem({ name: 'NotAllowedError' }, 'add'), /not turned on/)
  assert.equal(passkeyProblem(Object.assign(new Error('From the server.'), { code: 'X' }), 'add'), 'From the server.')
  assert.match(passkeyProblem(new Error('0x80090011'), 'add'), /password still works/)
})

test('the mark for staff is only in the QR code on the screen', () => {
  const link = passLink('https://app.play4perks.com', { roomCode: '6326749', code: 'ABCD234', referrals: true })
  assert.equal(link.includes('t='), false)
  assert.equal(screenLink(link, 'ab_-1234'), `${link}&t=ab_-1234`)
  assert.equal(screenLink(link, undefined), link, 'an older server gives no mark')
})

test('Face ID opens by itself only where it is on, and not right after Log out', () => {
  const store = () => { const kept = new Map(); return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) } }
  Object.assign(window, { localStorage: store(), sessionStorage: store() })
  assert.equal(opensByItself(''), false, 'not turned on here')
  window.localStorage.setItem('p4p_passkey', '{"row":1,"id":"ab"}')
  assert.equal(opensByItself(''), true)
  assert.equal(opensByItself('Your game room is closed.'), false, 'a message to read first')
  signedOutByHand()
  assert.equal(opensByItself(''), false)
  forgetSignedOut()
  assert.equal(opensByItself(''), true)
  assert.equal(quietProblem({ name: 'NotAllowedError', code: 0 }), true, 'closed by the player')
  assert.equal(quietProblem({ code: 'UNKNOWN_PASSKEY' }), false)
})

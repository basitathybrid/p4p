import test from 'node:test'
import assert from 'node:assert/strict'
import { viewportFor } from './boxZoom.js'

const PLAIN = 'width=device-width, initial-scale=1.0'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

test('an iPhone and an iPad do not zoom in when a box is tapped', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1'
  const once = viewportFor(PLAIN, { userAgent: iphone, touchPoints: 5 })
  assert.equal(once, `${PLAIN}, maximum-scale=1`)
  assert.equal(viewportFor(once, { userAgent: iphone, touchPoints: 5 }), once)
  assert.match(viewportFor(PLAIN, { userAgent: MAC, touchPoints: 5 }), /maximum-scale=1$/) // an iPad says it is a Mac
})

test('Android and computers are left alone, because there it would block two fingers', () => {
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36'
  assert.equal(viewportFor(PLAIN, { userAgent: android, touchPoints: 5 }), PLAIN)
  assert.equal(viewportFor(PLAIN, { userAgent: MAC, touchPoints: 0 }), PLAIN)
})

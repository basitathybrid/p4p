import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deviceOf, HIDE_DAYS, iconCounts, installWay, lineHidden } from './installApp.js'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

test('each device gets the way that works on it', () => {
  assert.equal(installWay({ userAgent: IPHONE, touchPoints: 5 }), 'ios')
  assert.equal(installWay({ userAgent: IPHONE.replace('Version/18.5', 'CriOS/143.0'), touchPoints: 5 }), 'ios-chrome')
  assert.equal(installWay({ userAgent: IPHONE.replace('Version/18.5', 'FxiOS/146.0'), touchPoints: 5 }), 'ios-other')
  assert.equal(installWay({ userAgent: IPHONE.replace('Version/18.5', 'EdgiOS/143.0 Version/18.5'), touchPoints: 5 }), 'ios-other')
  assert.equal(installWay({ userAgent: MAC, touchPoints: 5 }), 'ios') // an iPad
  assert.equal(installWay({ userAgent: ANDROID, touchPoints: 5, hasPrompt: true }), 'prompt')
  assert.equal(installWay({ userAgent: ANDROID, touchPoints: 5 }), 'android-chrome')
  assert.equal(installWay({ userAgent: ANDROID.replace('Chrome/', 'SamsungBrowser/29.0 Chrome/'), touchPoints: 5 }), 'android')
  assert.equal(installWay({ userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', touchPoints: 5 }), 'android')
  assert.equal(installWay({ userAgent: MAC, hasPrompt: true }), 'prompt')
  assert.equal(installWay({ userAgent: MAC }), null) // a computer that cannot do it
})

test('inside Facebook, Messenger or Instagram the player opens the browser first', () => {
  assert.equal(installWay({ userAgent: `${IPHONE} [FBAN/FBIOS;FBAV/490.0]`, touchPoints: 5 }), 'inapp')
  assert.equal(installWay({ userAgent: `${IPHONE} Instagram 380.0`, touchPoints: 5 }), 'inapp')
  assert.equal(installWay({ userAgent: `${ANDROID.replace('; K)', '; K; wv)')} [FB_IAB/FB4A;FBAV/490.0;]`, touchPoints: 5 }), 'inapp')
})

test('no button once the app is on the device', () => {
  assert.equal(installWay({ userAgent: IPHONE, touchPoints: 5, standalone: true }), null)
  assert.equal(installWay({ userAgent: ANDROID, touchPoints: 5, installed: true }), null)
  // Taken off again: Chrome offers it again.
  assert.equal(installWay({ userAgent: ANDROID, touchPoints: 5, installed: true, hasPrompt: true }), 'prompt')
})

test('nor for a player who added it to an iPhone or iPad, also inside Facebook', () => {
  assert.equal(installWay({ userAgent: IPHONE, touchPoints: 5, installed: true }), null)
  assert.equal(installWay({ userAgent: MAC, touchPoints: 5, installed: true }), null)
  assert.equal(installWay({ userAgent: `${IPHONE} [FBAN/FBIOS;FBAV/490.0]`, touchPoints: 5, installed: true }), null)
  assert.deepEqual([IPHONE, MAC, ANDROID].map((userAgent) => deviceOf({ userAgent, touchPoints: 5 })), ['iphone', 'ipad', 'android'])
  assert.equal(deviceOf({ userAgent: MAC }), null)
})

test('a deleted icon is never reported, so it only counts while it is used', () => {
  const now = Date.UTC(2027, 0, 31)
  const hour = 3600
  assert.equal(iconCounts({ secondsAgo: hour }, now), true)
  assert.equal(iconCounts({ secondsAgo: 71 * hour }, now), true)
  assert.equal(iconCounts({ secondsAgo: 73 * hour }, now), false, 'not opened from the icon for 3 days')
  assert.equal(iconCounts({ secondsAgo: hour, signedInAt: now - 60000 }, now), false, 'signed in again here since')
  assert.equal(iconCounts({ secondsAgo: 30, signedInAt: now - 60000 }, now), true, 'and opened from the icon after that')
  assert.equal(iconCounts({ secondsAgo: NaN }, now), false)
})

test('the X hides the line for a month', () => {
  const now = Date.UTC(2027, 0, 31)
  const day = 24 * 60 * 60 * 1000
  assert.equal(lineHidden(null, now), false)
  assert.equal(lineHidden(String(now), now), true)
  assert.equal(lineHidden(String(now - (HIDE_DAYS - 1) * day), now), true)
  assert.equal(lineHidden(String(now - HIDE_DAYS * day), now), false)
})

test('the app file names pictures that exist, in the sizes it promises', () => {
  const read = (path) => readFileSync(new URL(`../public${path}`, import.meta.url))
  const manifest = JSON.parse(read('/manifest.json'))
  assert.equal(manifest.display, 'standalone')
  for (const icon of manifest.icons) {
    const png = read(icon.src)
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes)
  }
  assert.deepEqual(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`), ['192x192 any', '512x512 any', '512x512 maskable'])
})

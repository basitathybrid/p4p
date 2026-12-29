import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { manifestFor } from './installApp.js'
import { keyBytes, lineHidden, pushWay } from './pushApp.js'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

test('An iPhone needs the Home Screen first', () => {
  assert.equal(pushWay({ userAgent: IPHONE }), 'install')
  assert.equal(pushWay({ userAgent: IPHONE, standalone: true, supported: true }), 'ask')
  assert.equal(pushWay({ userAgent: IPHONE, standalone: true }), 'update')
  assert.equal(pushWay({ userAgent: IPHONE, standalone: true, supported: true, permission: 'denied' }), 'blocked')
  assert.equal(pushWay({ userAgent: MAC, touchPoints: 5 }), 'install', 'an iPad says it is a Mac')
  assert.equal(pushWay({ userAgent: `${IPHONE} [FBAN/FBIOS]` }), 'inapp')
})

test('Android and computers switch them on in the browser', () => {
  assert.equal(pushWay({ userAgent: ANDROID, supported: true }), 'ask')
  assert.equal(pushWay({ userAgent: ANDROID, supported: true, permission: 'denied' }), 'blocked')
  assert.equal(pushWay({ userAgent: MAC, supported: true }), 'ask')
  assert.equal(pushWay({ userAgent: MAC }), null)
})

test('The line stays away for a month, and the key is read right', () => {
  assert.ok(lineHidden(1000, 2000))
  assert.ok(!lineHidden(1000, 1000 + 31 * 86400000))
  assert.ok(!lineHidden(null))
  assert.deepEqual([...keyBytes('BP_-')], [4, 255, 254])
})

test('The service worker never keeps pages or files', () => {
  const code = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
  assert.ok(!/addEventListener\('fetch'|caches\./.test(code))
})

test('The service worker opens only players’ and supervisors’ pages', () => {
  const code = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
  const areaOf = new Function('path', `return ${/areaOf = \(path\) => (.+)/.exec(code)[1]}`)
  assert.deepEqual(['/customer/promos', '/supervisor', '/supervisor/chat', '/basic-user/chat', '/supervisorlogin', '/basicuserlogin', '/customers', '/rules'].map(areaOf), ['customer', 'supervisor', 'supervisor', 'basic-user', undefined, undefined, undefined, undefined])
  const staff = JSON.parse(readFileSync(new URL('../public/manifest-staff.json', import.meta.url), 'utf8'))
  assert.deepEqual([staff.start_url, staff.id, staff.scope], ['/supervisor', '/supervisor', '/'])
  const basic = JSON.parse(readFileSync(new URL('../public/manifest-basic.json', import.meta.url), 'utf8'))
  assert.deepEqual([basic.start_url, basic.id, basic.scope], ['/basic-user', '/basic-user', '/'])
})

test('A page arrives with its own Home Screen icon already in it', () => {
  const code = /<script>([\s\S]+?)<\/script>/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1]
  const written = (pathname) => {
    let html = ''
    new Function('document', 'location', code)({ write: (text) => { html += text } }, { pathname })
    return [/href="([^"]+)"/.exec(html)[1], /content="([^"]+)"/.exec(html)[1]]
  }
  for (const path of ['/supervisorlogin', '/supervisor', '/supervisor/chat']) assert.deepEqual(written(path), ['/manifest-staff.json', 'P4P Staff'], path)
  for (const path of ['/basicuserlogin', '/basic-user', '/basic-user/chat']) assert.deepEqual(written(path), ['/manifest-basic.json', 'P4P Staff'], path)
  for (const path of ['/', '/login', '/customer', '/r/1234567']) assert.deepEqual(written(path), ['/manifest.json', 'Play4Perks'], path)
  for (const path of ['/supervisorlogin', '/basicuserlogin', '/basic-user/chat', '/customer', '/']) assert.equal(manifestFor(path), written(path)[0], path)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { nameLines, passLink, qrDrawing, socialLink } from './perkPass.js'

test('The QR code is an invitation only while Refer a Friend is on', () => {
  const pass = { roomCode: '1234567', code: 'ABC2345' }
  assert.equal(passLink('https://x.test', { ...pass, referrals: true }), 'https://x.test/signup?room=1234567&ref=ABC2345')
  assert.equal(passLink('https://x.test', { ...pass, referrals: false }), 'https://x.test/signup?room=1234567&pass=ABC2345')
})

test('The drawing leaves the middle free for the lion', () => {
  const { size, squares, logo } = qrDrawing('https://app.play4perks.com/signup?room=1234567&ref=ABC2345')
  assert.ok(size >= 33 && size <= 49)
  assert.ok(Number.isInteger(logo.at))
  for (const [, x, y, width] of squares.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
    assert.ok(+y < logo.at || +y >= logo.at + logo.wide || +x + +width <= logo.at || +x >= logo.at + logo.wide)
  }
})

test('Names on two lines', () => {
  assert.deepEqual(nameLines(' Rosa  Maria Diaz '), ['Rosa', 'Maria Diaz'])
  assert.deepEqual(nameLines('Rosa'), ['Rosa', ''])
  assert.deepEqual(nameLines(''), ['Member', ''])
})

test('Only real Facebook, Instagram and Telegram pages open', () => {
  assert.equal(socialLink('facebook', 'https://www.facebook.com/rosa'), 'https://www.facebook.com/rosa')
  assert.equal(socialLink('facebook', 'https://evil.com/?facebook.com/'), null)
  assert.equal(socialLink('facebook', 'javascript:alert(1)//facebook.com/'), null)
  assert.equal(socialLink('facebook', 'Rosa Diaz'), null)
  assert.equal(socialLink('instagram', '@rosa.d'), 'https://www.instagram.com/rosa.d/')
  assert.equal(socialLink('telegram', 'rosa_d'), 'https://t.me/rosa_d')
  assert.equal(socialLink('telegram', '../evil'), null)
})

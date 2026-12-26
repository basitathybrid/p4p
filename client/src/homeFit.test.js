import test from 'node:test'
import assert from 'node:assert/strict'
import { fillScale, narrowest } from './homeFit.js'

test('the home page is as large as fits, and always as wide as the screen', () => {
  // A design that is 750 high at any width shrinks to a 664 high screen, and is drawn wider for it.
  const scale = fillScale({ width: 375, height: 664, heightAt: () => 750 })
  assert.ok(scale * 750 <= 664 && scale * 750 > 660)
  assert.ok(375 / scale > 375)

  // Room to spare: it grows, but only until it would be drawn too narrow.
  assert.equal(fillScale({ width: 430, height: 2000, heightAt: () => 750 }), 430 / 340)
  assert.equal(fillScale({ width: 320, height: 2000, heightAt: () => 750 }), 1)

  assert.equal(narrowest(768, 1024), 620)
  assert.equal(narrowest(1024, 768), 820)
  assert.equal(narrowest(568, 320), 568)
})

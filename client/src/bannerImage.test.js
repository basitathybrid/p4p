import test from 'node:test'
import assert from 'node:assert/strict'
import { fitWidth, formatBytes } from './bannerImage.js'

test('big pictures shrink to 2400 wide and keep their shape', () => {
  assert.deepEqual(fitWidth(6000, 2000), { width: 2400, height: 800 })
  assert.deepEqual(fitWidth(4032, 3024), { width: 2400, height: 1800 })
  assert.deepEqual(fitWidth(1200, 400), { width: 1200, height: 400 })
})

test('sizes read nicely', () => {
  assert.equal(formatBytes(512 * 1024), '512 KB')
  assert.equal(formatBytes(8.24 * 1024 * 1024), '8.2 MB')
})

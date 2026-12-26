import test from 'node:test'
import assert from 'node:assert/strict'
import { coverCrop, dragView, fitWidth, isCoverShape, START_VIEW, wholeRect } from './bannerImage.js'

test('a photo in the cover shape shows completely', () => {
  assert.deepEqual(coverCrop(1200, 400), { sx: 0, sy: 0, sw: 1200, sh: 400 })
  assert.equal(isCoverShape(1200, 400), true)
  assert.equal(isCoverShape(4032, 3024), false)
})

test('a tall photo fills the width and shows the middle', () => {
  assert.deepEqual(coverCrop(3000, 4000), { sx: 0, sy: 1500, sw: 3000, sh: 1000 })
})

test('a very wide photo fills the height', () => {
  assert.deepEqual(coverCrop(5000, 1000), { sx: 1000, sy: 0, sw: 3000, sh: 1000 })
})

test('dragging down shows more of the top and stops at the edge', () => {
  const moved = dragView(START_VIEW, 0, 100, 3000, 4000, 300)
  assert.ok(Math.abs(coverCrop(3000, 4000, moved).sy - 500) < 0.001)
  assert.equal(dragView(START_VIEW, 0, 9999, 3000, 4000, 300).y, 0)
  assert.equal(dragView(START_VIEW, 0, -9999, 3000, 4000, 300).y, 1)
  assert.equal(dragView(START_VIEW, 80, 0, 3000, 4000, 300).x, 0.5)
})

test('zooming in stays inside the photo', () => {
  const { sx, sy, sw, sh } = coverCrop(1200, 400, { zoom: 2, x: 1, y: 1 })
  assert.deepEqual({ sx, sy, sw, sh }, { sx: 600, sy: 200, sw: 600, sh: 200 })
})

test('the whole photo fits in the middle of the cover', () => {
  assert.deepEqual(wholeRect(1000, 1000, 1500, 500), { x: 500, y: 0, w: 500, h: 500 })
})

test('big pictures shrink to 2400 wide and keep their shape', () => {
  assert.deepEqual(fitWidth(6000, 2000), { width: 2400, height: 800 })
  assert.deepEqual(fitWidth(1200, 400), { width: 1200, height: 400 })
})

test('a logo is shrunk but keeps its shape, and a small one is not made bigger', async () => {
  const { fitLogo, LOGO_SIZE } = await import('./bannerImage.js')
  assert.deepEqual(fitLogo(1600, 800), { width: LOGO_SIZE, height: LOGO_SIZE / 2 })
  assert.deepEqual(fitLogo(500, 1000), { width: LOGO_SIZE / 2, height: LOGO_SIZE })
  assert.deepEqual(fitLogo(100, 60), { width: 100, height: 60 })
  assert.deepEqual(fitLogo(5000, 2), { width: LOGO_SIZE, height: 1 })
})

test('the empty see-through edges of a logo are found', async () => {
  const { solidArea } = await import('./bannerImage.js')
  const pixels = new Uint8ClampedArray(5 * 4 * 4)
  assert.deepEqual(solidArea(pixels, 5, 4), { x: 0, y: 0, width: 5, height: 4 }, 'all empty: keep the whole picture')
  for (const [x, y] of [[1, 1], [3, 2]]) pixels[(y * 5 + x) * 4 + 3] = 255
  assert.deepEqual(solidArea(pixels, 5, 4), { x: 1, y: 1, width: 3, height: 2 })
})

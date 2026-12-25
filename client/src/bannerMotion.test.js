import test from 'node:test'
import assert from 'node:assert/strict'
import { GRID, averaged, difference, greys, matchScene, toHex } from './bannerMotion/match.js'
import { SCENE_NAMES, sceneShader } from './bannerMotion/scenes.js'
import SIGNATURES from './bannerMotion/signatures.js'

const values = (hex) => hex.match(/../g).map((pair) => parseInt(pair, 16))

test('every known banner has a scene and a full signature', () => {
  assert.deepEqual(Object.keys(SIGNATURES).sort(), [...SCENE_NAMES].sort())
  for (const hex of Object.values(SIGNATURES)) assert.equal(hex.length, GRID[0] * GRID[1] * 2)
})

test('a banner is recognised, also when it was saved again and looks slightly different', () => {
  for (const [scene, hex] of Object.entries(SIGNATURES)) {
    assert.equal(matchScene(values(hex)), scene)
    assert.equal(matchScene(values(hex).map((value, i) => Math.max(0, Math.min(255, value + (i % 2 ? 8 : -8))))), scene)
  }
})

test('any other picture stays still', () => {
  const size = GRID[0] * GRID[1]
  for (const shade of [0, 60, 128, 255]) assert.equal(matchScene(Array(size).fill(shade)), null)
  assert.equal(matchScene(values(SIGNATURES.ring).reverse()), null)
  assert.equal(matchScene([1, 2, 3]), null)
  const names = Object.keys(SIGNATURES)
  for (const a of names) for (const b of names) if (a !== b) assert.ok(difference(values(SIGNATURES[a]), SIGNATURES[b]) > 20)
})

test('greys and hex', () => {
  assert.deepEqual(greys([255, 255, 255, 255, 0, 0, 0, 255]), [255, 0])
  assert.equal(toHex([0, 15, 255]), '000fff')
})

test('each scene makes a complete drawing program', () => {
  for (const name of SCENE_NAMES) {
    const source = sceneShader(name)
    assert.match(source, /#define W vec2\(\d+\.0,\d+\.0\)/)
    assert.equal(source.split('{').length, source.split('}').length)
    assert.ok(!source.includes('undefined'))
  }
  assert.equal(sceneShader('nothing'), '')
})

test('the tiny copy is an exact average of each block, so every browser makes the same one', () => {
  // 4 by 2 pixels in blocks of 2: the left block is 0, 100, 0, 100 and the right one all 40.
  const row = [[0, 0, 0, 255], [100, 100, 100, 255], [40, 40, 40, 255], [40, 40, 40, 255]].flat()
  assert.deepEqual(greys(averaged([...row, ...row], 4, 2)), [50, 40])
})

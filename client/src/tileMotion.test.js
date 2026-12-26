import test from 'node:test'
import assert from 'node:assert/strict'
import { ROUND_SECONDS, tileTurn } from './tileMotion.js'

test('every tile on screen has its own turn inside one round', () => {
  for (const [count, showAll, shown] of [[13, true, 13], [12, false, 6], [4, false, 4]]) {
    const turns = Array.from({ length: shown }, (_, index) => tileTurn(index, count, showAll))
    assert.equal(new Set(turns).size, shown)
    assert.ok(turns.every((turn) => turn >= 0 && turn < ROUND_SECONDS))
  }
  assert.equal(tileTurn(7, 12, false), tileTurn(1, 12, false))
})

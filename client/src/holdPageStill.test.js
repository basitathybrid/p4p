import test from 'node:test'
import assert from 'node:assert/strict'
import { movingList } from './components/layout/holdPageStill.js'

const styleOf = (element) => ({ overflowY: element.overflowY || 'visible' })

test('only a list with more to show scrolls inside an open header box', () => {
  const page = { scrollHeight: 3000, clientHeight: 800, overflowY: 'auto', parentElement: null }
  const box = { scrollHeight: 400, clientHeight: 400, overflowY: 'auto', parentElement: page }
  const line = { scrollHeight: 44, clientHeight: 44, parentElement: box }
  assert.equal(movingList(line, box, styleOf), null, 'everything fits: nothing moves, the page neither')
  box.scrollHeight = 600
  assert.equal(movingList(line, box, styleOf), box)
  box.overflowY = 'hidden'
  assert.equal(movingList(line, box, styleOf), null)
})

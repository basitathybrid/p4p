import assert from 'node:assert/strict'
import test from 'node:test'
import { createPlaces } from './scrollPlace.js'

const HOME = '/supervisor'

test('going back returns to the place where the page was left', () => {
  const places = createPlaces()
  places.keep('a', HOME, 640)
  places.keep('b', '/supervisor/tiers', 90)
  assert.equal(places.find({ type: 'POP', step: 'a', page: HOME, samePage: false }), 640)
})

test('a page opened anew starts at its top, and the Home button returns to the tiles', () => {
  const places = createPlaces()
  places.keep('a', HOME, 640)
  assert.equal(places.find({ type: 'PUSH', step: 'c', page: HOME, samePage: false }), 0)
  assert.equal(places.find({ type: 'PUSH', step: 'c', page: HOME, samePage: false, keepPlace: true }), 640)
  assert.equal(places.find({ type: 'PUSH', step: 'c', page: '/supervisor/staff', samePage: false, keepPlace: true }), 0)
})

test('tabs and filters on the same page, links to a part, and a first visit move nothing', () => {
  const places = createPlaces()
  assert.equal(places.find({ type: 'REPLACE', step: 'b', page: HOME, samePage: true }), null)
  assert.equal(places.find({ type: 'PUSH', step: 'b', page: HOME, samePage: false, hash: '#x' }), null)
  assert.equal(places.find({ type: 'POP', step: 'default', page: HOME, samePage: null }), null)
})

test('places survive a reload, and only the newest are kept', () => {
  const places = createPlaces()
  for (let step = 0; step < 100; step += 1) places.keep(`s${step}`, `/p${step}`, step)
  const again = createPlaces(JSON.parse(JSON.stringify(places.saved())))
  assert.equal(again.saved().steps.length, 60)
  assert.equal(again.find({ type: 'POP', step: 's99', page: '/p99', samePage: null }), 99)
  assert.equal(again.find({ type: 'POP', step: 's1', page: '/p1', samePage: false }), 0)
})

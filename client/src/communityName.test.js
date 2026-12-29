import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nameParts } from './communityName.js'

const looks = (name) => nameParts(name).words.map(({ text, look }) => `${text}:${look}`).join(' ')

test('the last word is gold and emoji keep their colours', () => {
  assert.equal(looks('Freeplay  Kingz XXV 🐉'), 'Freeplay:silver Kingz:silver XXV:gold 🐉:picture')
  assert.equal(looks('Kingz'), 'Kingz:silver')
  assert.equal(looks('Room 7'), 'Room:silver 7:gold')
  assert.equal(looks(''), '')
})
test('a longer name counts as longer', () => {
  assert.ok(nameParts('Freeplay Kingz XXV').length > nameParts('Freeplay Kingz').length)
  assert.equal(nameParts('Ab').length, 6.8)
})

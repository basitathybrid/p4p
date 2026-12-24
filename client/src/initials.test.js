import test from 'node:test'
import assert from 'node:assert/strict'
import { initials } from './initials.js'

test('an avatar shows the first letters of the first two words', () => {
  assert.equal(initials('ZZ Test Player'), 'ZT')
  assert.equal(initials('  rosa   localtest '), 'RL')
  assert.equal(initials('Sara K.'), 'SK')
  assert.equal(initials('Damian'), 'D')
  assert.equal(initials(''), '?')
  assert.equal(initials(null, ''), '')
})

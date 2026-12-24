import test from 'node:test'
import assert from 'node:assert/strict'
import { initials } from './initials.js'

test('an avatar shows the first letters of the first and last word', () => {
  assert.equal(initials('ZZ Test Player'), 'ZP')
  assert.equal(initials('Jason de la Cruz'), 'JC')
  assert.equal(initials('Test Player 65'), 'T')
  assert.equal(initials('  rosa   localtest '), 'RL')
  assert.equal(initials('Sara K.'), 'SK')
  assert.equal(initials('Damian'), 'D')
  assert.equal(initials(''), '?')
  assert.equal(initials(null, ''), '')
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { searchGames } from './gameSearch.js'

const games = [{ name: 'Golden Dragon' }, { name: 'Dragon Fury', alsoCalled: 'VB Link' }, { name: '4 King Poker' }]
const names = (text) => searchGames(games, text).map((game) => game.name)

test('a game is found by its name or by the name on its picture', () => {
  assert.deepEqual(names('dragon'), ['Golden Dragon', 'Dragon Fury'])
  assert.deepEqual(names(' 4KING '), ['4 King Poker'])
  assert.deepEqual(names('vblink'), ['Dragon Fury'])
  assert.deepEqual(names('chess'), [])
  assert.equal(names('  ').length, 3)
})

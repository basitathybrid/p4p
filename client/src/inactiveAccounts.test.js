import test from 'node:test'
import assert from 'node:assert/strict'
import { inTab, roomActions, withPlayer } from './inactiveAccounts.js'

const room = (id, state) => ({ id, state })
const players = [
  { phone: '1', name: 'Ann', rooms: [room(1, 'inactive'), room(2, 'active')] },
  { phone: '2', name: 'Ben', rooms: [room(1, 'removed'), room(2, 'active')] },
  { phone: '3', name: 'Cat', rooms: [room(1, 'removed')], banned: true },
  { phone: '4', name: 'Dan', rooms: [room(1, 'waiting'), room(3, 'active')] },
]
const names = (id) => inTab(players, id).map((player) => player.name)

test('each list holds the right players, and banned numbers are in none of them', () => {
  assert.deepEqual([names('inactive'), names('removed'), names('several'), names('banned')], [['Ann'], ['Ben'], ['Ann', 'Dan'], []])
})

test('only what the server allows is offered', () => {
  const offered = (state) => roomActions({ state }).map(([action]) => action)
  assert.deepEqual(['inactive', 'removed', 'active', 'waiting'].map(offered), [['remove', 'open'], ['back'], [], []])
})

test('a changed player takes their own place in the list', () => {
  const changed = { phone: '2', name: 'Ben', rooms: [room(1, 'active')] }
  assert.deepEqual(withPlayer(players, changed).map((player) => player.rooms.length), [2, 1, 1, 2])
  assert.equal(withPlayer(players, { phone: '9', rooms: [] }), players)
  assert.equal(withPlayer(players, null), players)
})

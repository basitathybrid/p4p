import test from 'node:test'
import assert from 'node:assert/strict'
import { askForGameRoom, mustChooseGameRoom } from './roomChoice.js'

const storage = () => {
  const kept = new Map()
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) }
}

test('after signing in, every player page waits until a game room is opened', () => {
  const kept = storage()
  assert.equal(mustChooseGameRoom('/customer', kept), false)
  askForGameRoom(true, kept)
  assert.equal(mustChooseGameRoom('/customer', kept), true)
  assert.equal(mustChooseGameRoom('/customer/missions', kept), true)
  assert.equal(mustChooseGameRoom('/customer/choose-room', kept), false)
  assert.equal(mustChooseGameRoom('/customer/join-room/', kept), false)
  askForGameRoom(false, kept)
  assert.equal(mustChooseGameRoom('/customer', kept), false)
})

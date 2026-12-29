import test from 'node:test'
import assert from 'node:assert/strict'
import { askForGameRoom, findRooms, mustChooseGameRoom, needsRoomSearch, pageOfChosenRoom } from './roomChoice.js'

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

test('coming from the home page\'s Chat button, the chosen room opens on its chat', () => {
  const kept = storage()
  askForGameRoom(true, kept)
  assert.equal(pageOfChosenRoom({ status: 'approved' }, kept), '/customer')
  askForGameRoom(true, kept, true)
  assert.equal(mustChooseGameRoom('/customer/chat', kept), true)
  assert.equal(pageOfChosenRoom({ status: 'approved' }, kept), '/customer/chat')
  assert.equal(pageOfChosenRoom({ status: 'pending_review' }, kept), '/customer/waiting?chat=1')
  askForGameRoom(true, kept)
  assert.equal(pageOfChosenRoom({ status: 'approved' }, kept), '/customer')
})

test('game rooms are found by words of the name in any order, or by part of the ID', () => {
  const rooms = [{ name: 'Freeplay Kingz', roomCode: '6326749' }, { name: 'Sunset Lounge 24', roomCode: '7770001' }]
  const found = (search) => findRooms(rooms, search).map((room) => room.name)
  assert.deepEqual(found('  '), ['Freeplay Kingz', 'Sunset Lounge 24'])
  assert.deepEqual(found('KINGZ free'), ['Freeplay Kingz'])
  assert.deepEqual(found('632 67'), ['Freeplay Kingz'])
  assert.deepEqual(found('24'), ['Sunset Lounge 24'])
  assert.deepEqual(found('nobody'), [])
  assert.deepEqual([needsRoomSearch(rooms), needsRoomSearch(Array(5).fill(rooms[0]))], [false, true])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { playClock } from './playClock.js'

function clock() {
  const beats = []
  const timers = new Set()
  const state = { visible: true }
  const made = playClock({ beat: async (id, leaving) => { beats.push(leaving ? `${id} leaving` : id) }, visible: () => state.visible, every: (work) => { timers.add(work); return () => timers.delete(work) } })
  return { ...made, beats, timers, state, tick: () => timers.forEach((work) => work()) }
}

test('a running game is heard while it is on the screen, and once more at its end', async () => {
  const game = clock()
  assert.deepEqual(await game.start(Promise.resolve({ play: 'a', run: null })), { play: 'a', run: null })
  game.tick()
  game.state.visible = false
  game.tick()
  game.state.visible = true
  game.stop()
  game.stop()
  game.tick()
  assert.deepEqual(game.beats, ['a', 'a'])
})

test('the next game ends the one before, leaving ends the last', async () => {
  const game = clock()
  await game.start(Promise.resolve({ play: 'a' }))
  await game.start(Promise.resolve({ play: 'b' }))
  game.stop(true)
  assert.deepEqual([game.beats, game.timers.size], [['a', 'b leaving'], 0])
})

test('a game that was over before the server answered keeps no clock, and a failed start neither', async () => {
  const game = clock()
  let answer
  const started = game.start(new Promise((done) => { answer = done }))
  game.stop()
  answer({ play: 'a' })
  await started
  assert.deepEqual([game.beats, game.timers.size], [['a'], 0])
  await assert.rejects(game.start(Promise.reject(new Error('no internet'))))
  game.stop()
  assert.deepEqual([game.beats, game.timers.size], [['a'], 0])
})

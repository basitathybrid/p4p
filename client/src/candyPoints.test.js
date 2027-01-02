import test from 'node:test'
import assert from 'node:assert/strict'
import { pointsGame } from '../public/play/candy-cartel/points-game.js'
import { BETS, UNLOCK } from '../public/play/candy-cartel/rules.js'
import { replay } from '../public/play/candy-cartel/run.js'

// The rest of the work is shared with Stella’s Magic Rose (stellaPoints.test.js).
test('a finished round of Candy Cartel sends the spins that were made, and the server can play them again', async () => {
  const box = new Map()
  const sent = []
  let time = 1000
  const game = await pointsGame({
    clock: () => time,
    storage: { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value) },
    app: {
      levels: async () => ({ opensIn: 3600000, prize: 50, done: false, run: null, seed: null }),
      level: async () => ({ run: 'r1', seed: 4242 }),
      won: async (run, moves) => { sent.push([run, moves]); return { added: 50, message: 'ok' } },
    },
  })
  let now = await game.step({ action: 'open' })
  while (!now.state.end) {
    time += 5000
    const { paid, balance, power } = now.state
    now = await game.step({ action: 'spin', version: now.version, bet: paid && balance ? [...BETS].reverse().find((bet) => bet <= Math.max(1, balance / 5)) : 0, power: power ? 'boost' : null })
    assert.equal(now.error, undefined)
  }
  assert.ok(UNLOCK < now.state.balance)
  assert.equal((await game.saved()).added, 50)
  const [[run, moves]] = sent
  assert.deepEqual([run, now.state.balance, replay(4242, moves).state.balance], ['r1', 400, 400])
  assert.equal(replay(4243, moves)?.state.end || 0, 0)
  assert.equal(replay(4242, moves.slice(0, -1)).state.end, 0)
})

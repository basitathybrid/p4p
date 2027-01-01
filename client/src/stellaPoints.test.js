import test from 'node:test'
import assert from 'node:assert/strict'
import { pointsGame } from '../public/play/stellas-magic-rose/points-game.js'
import { BETS } from '../public/play/stellas-magic-rose/rules.js'
import { replay } from '../public/play/stellas-magic-rose/run.js'

const HOUR = 3600000
function setup(over = {}) {
  const box = new Map()
  const at = { time: 1000, day: { opensIn: 5 * HOUR, prize: 50, done: false, run: null, seed: null }, sent: [], ...over }
  const storage = { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value) }
  const app = {
    levels: async () => at.day,
    level: async () => at.level || { run: 'r1', seed: 77 },
    won: async (run, moves) => { at.sent.push([run, moves]); return at.answer || { added: 50, message: 'ok' } },
  }
  return { at, open: () => pointsGame({ app, storage, clock: () => at.time }) }
}
async function playOn(game, at, most = Infinity) {
  let now = await game.step({ action: 'open' })
  for (let n = 0; !now.state.end && n < most; n += 1) {
    at.time += 5000
    const { paid, balance, power } = now.state
    now = await game.step({ action: 'spin', version: now.version, bet: paid ? [...BETS].reverse().find((bet) => bet <= Math.max(1, balance / 5)) : 0, power: power ? 'strike' : null })
    assert.equal(now.error, undefined)
  }
  return now
}

test('a finished run sends exactly the spins that were made, and the next one opens the next day', async () => {
  const { at, open } = setup()
  const game = await open()
  const now = await playOn(game, at)
  assert.equal(now.state.balance, 500)
  assert.equal((await game.saved()).added, 50)
  assert.equal(game.done(), true)
  const [[run, moves]] = at.sent
  assert.equal(run, 'r1')
  assert.equal(replay(77, moves).state.balance, 500)
  assert.equal(now.state.end, 1000 + 5 * HOUR + 2000)
  at.time = now.state.end
  at.day = { ...at.day, run: null, done: false }
  assert.equal((await game.step({ action: 'open' })).state.end, 0)
})

test('a run goes on where the player left it, and a finished one that was not saved is sent again', async () => {
  const { at, open } = setup()
  const before = await playOn(await open(), at, 6)
  at.day = { ...at.day, run: 'r1', seed: 77 }
  const game = await open()
  const now = await game.step({ action: 'open' })
  assert.deepEqual([now.state.balance, now.state.spins, now.state.cells], [before.state.balance, before.state.spins, before.state.cells])
  at.answer = { message: 'no internet' }
  await playOn(game, at)
  assert.equal((await game.saved()).added, undefined)
  assert.equal(game.done(), false)
  at.answer = null
  const later = await open()
  assert.equal((await later.saved()).added, 50)
  assert.deepEqual(at.sent[0], at.sent[1])
})

test('without points to win it says why; a run that is too old starts again', async () => {
  assert.deepEqual(await setup({ day: { opensIn: 1, message: 'Your meter is full.' } }).open(), { message: 'Your meter is full.' })
  const { at, open } = setup({ day: { opensIn: HOUR, prize: 50, done: true, run: null } })
  assert.equal((await (await open()).step({ action: 'open' })).state.balance, 500)
  Object.assign(at, { day: { opensIn: HOUR, prize: 50, done: false, run: 'r1', seed: 77 } })
  await playOn(await open(), at, 3)
  at.level = { run: 'r2', seed: 9 }
  const game = await open()
  const now = await game.step({ action: 'open' })
  const spin = await game.step({ action: 'spin', version: now.version, bet: 0, power: null })
  assert.deepEqual([spin.error, spin.state.balance, Boolean(spin.note)], ['sync', 0, true])
  at.level = { run: null, message: 'Locked.' }
  assert.deepEqual(await (await open()).step({ action: 'spin', version: 1, bet: 0, power: null }), { practice: true, message: 'Locked.' })
})

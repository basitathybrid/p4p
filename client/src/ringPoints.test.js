import test from 'node:test'
import assert from 'node:assert/strict'
import { think } from '../public/play/ring-queenz/rules.js'
import { won } from '../public/play/ring-queenz/run.js'

const app = { inApp: true, beaten: [], sent: [], over: 0 }
globalThis.P4PPoints = {
  inApp: true,
  levels: async () => ({ levels: app.beaten }),
  level: async (rank) => (app.beaten.includes(rank) ? { run: null, levels: app.beaten, message: 'You won this one this week.' } : { run: `r${rank}`, seed: 90 + rank, levels: app.beaten }),
  won: async (run, moves) => {
    app.sent.push([run, moves])
    if (app.offline) return { message: 'Please check your internet.' }
    app.beaten = [...app.beaten, Number(run.slice(1))]
    return { added: 10, levels: app.beaten }
  },
  over: () => { app.over += 1 },
}
const { corner } = await import('../public/play/ring-queenz/corner.js')

async function fight(rank, hint = false) {
  let now = await corner.ask({ action: 'open' })
  now = await corner.ask({ action: 'start', version: now.version, hero: 0, rival: 1, rank })
  if (hint) now = await corner.ask({ action: 'hint', version: now.version })
  while (!now.state.bout.result) now = await corner.ask({ action: 'play', version: now.version, m: think(now.state.bout, 10, 1, () => 0.5) })
  return now.state
}

test('a won fight sends the moves that were made, and the same fight is won again on the server', async () => {
  const before = app.sent.length
  let rank = 0
  for (const one of [1, 2, 3, 4]) if ((await fight(one, true)).bout.result === 1) { rank = one; break }
  assert.ok(rank, 'the strongest mind beats one of the weakest four')
  const [run, moves] = app.sent[before]
  assert.equal(run, `r${rank}`)
  assert.ok(moves.includes(14))
  assert.equal(won(90 + rank, rank, moves), true)
  assert.equal((await corner.saved()).added, 10)
  assert.deepEqual(corner.state().beaten, [rank])
  assert.equal(corner.next([1, 2]), 3)
  // Not with other luck for the same moves, a move less, or a second hint.
  assert.equal(won(90 + rank, rank, moves.slice(0, -1)), false)
  assert.equal(won(90 + rank, rank, [14, ...moves]), false)
  assert.equal(won(90 + rank, 11, moves), false)
  // The same rival gives nothing more this week, and the fight is only for the record.
  const sent = app.sent.length
  await fight(rank)
  assert.equal(app.sent.length, sent)
  assert.match(corner.note(), /this week/)
})

test('a win that could not be saved can be sent again; giving up loses', async () => {
  app.offline = true
  const rank = [1, 2, 3, 4, 5].find((one) => !app.beaten.includes(one))
  let state
  for (const one of [rank, rank + 1, rank + 2]) { state = await fight(one); if (state.bout.result === 1) break }
  assert.equal(state.bout.result, 1)
  assert.equal((await corner.saved()).added, undefined)
  app.offline = false
  assert.equal((await corner.again()).added, 10)
  let now = await corner.ask({ action: 'open' })
  now = await corner.ask({ action: 'start', version: now.version, hero: 0, rival: 1, rank: 9 })
  const sent = app.sent.length
  now = await corner.ask({ action: 'forfeit', version: now.version })
  assert.deepEqual([now.state.bout.result, now.state.streak, app.sent.length], [2, 0, sent])
  assert.equal((await corner.ask({ action: 'play', version: now.version, m: 3 })).error, 'finished')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { gamePoints, menuNote, resultNote } from './gamePoints.js'

const week = { tier: 'Silver', limit: 1000, won: 0, left: 1000, message: null }
const wait = () => Promise.resolve()
const settle = () => new Promise((done) => setTimeout(done, 5))

// A small server: gives every point it hears of.
function server({ run = 'r1', failures = 0 } = {}) {
  const calls = []
  let [given, broken] = [0, failures]
  const answer = (value) => { if (broken) { broken -= 1; throw new Error('no internet') } return value }
  return {
    calls,
    start: async () => { calls.push('start'); return answer({ run, week }) },
    report: async (id, body, leaving) => { calls.push({ id, ...body, leaving: Boolean(leaving) }); return answer({ runPoints: (given = Math.max(given, body.points)), week: { ...week, won: given, left: 1000 - given } }) },
  }
}

test('a run is started, its points sent once at a time, and the end says what was added', async () => {
  const shown = []
  const api = server()
  const game = gamePoints({ ...api, wait, show: (texts) => shown.push(texts) })
  await game.start()
  game.points(1); game.points(2); game.points(3)
  await settle()
  await game.end(7)
  assert.deepEqual(api.calls, ['start', { id: 'r1', points: 3, ended: false, leaving: false }, { id: 'r1', points: 7, ended: true, leaving: false }])
  assert.equal(shown.at(-1).result, '+7 points in your meter. Win 993 more by Sunday night to claim them all.')
  game.points(20)
  game.leave()
  await settle()
  assert.equal(api.calls.length, 3)
})

test('without internet it tries again, then says so', async () => {
  const shown = []
  const api = server({ failures: 2 })
  const game = gamePoints({ ...api, wait, show: (texts) => shown.push(texts) })
  await game.start()
  await game.end(5)
  assert.match(shown.at(-1).result, /^\+5 points/)
  const dead = gamePoints({ ...server({ failures: 99 }), wait, show: (texts) => shown.push(texts) })
  await dead.start()
  await dead.end(5)
  assert.match(shown.at(-1).result, /could not be saved/)
})

test('a run that cannot win anything reports nothing and says why', async () => {
  const shown = []
  const full = { ...week, left: 0, message: 'You won all your 1,000 points of this week.' }
  const calls = []
  const game = gamePoints({ start: async () => ({ run: null, week: full }), report: async (...call) => { calls.push(call) }, wait, show: (texts) => shown.push(texts) })
  await game.start()
  await game.end(20)
  assert.equal(shown.at(-1).result, full.message)
  assert.equal(calls.length, 0)
})

test('leaving in the middle of a run still sends its points', async () => {
  const api = server()
  const game = gamePoints({ ...api, wait: () => new Promise(() => {}), show: () => {} })
  await game.start()
  game.points(10)
  game.leave()
  assert.deepEqual(api.calls.at(-1), { id: 'r1', points: 10, ended: true, leaving: true })
})

test('the texts are honest when nothing counts', () => {
  assert.match(menuNote(null), /practice only/)
  assert.match(resultNote({ points: 20, given: 0, week: null }), /practice only/)
  assert.equal(resultNote({ points: 0, given: 0, week }), 'No points this time. Win 1,000 more by Sunday night to claim them all.')
  assert.equal(resultNote({ points: 1, given: 1, week }), '+1 point in your meter. Win 1,000 more by Sunday night to claim them all.')
})

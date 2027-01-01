import test from 'node:test'
import assert from 'node:assert/strict'
import { levelGame } from './levelGame.js'

const week = { left: 488, message: null }
const ask = (server, detail) => new Promise((reply) => { levelGame({ levels: async () => ({ levels: [1] }), ...server })({ ...detail, reply }) })

test('a level is asked for, and its point comes back with a text', async () => {
  const weeks = []
  const server = {
    start: async (level) => ({ run: 'r', seed: 7, levels: [1], week, level }),
    report: async (run, body) => ({ added: 1, runPoints: 1, levels: [1, 2], week, run, body }),
    onWeek: (now) => weeks.push(now),
  }
  assert.deepEqual(await ask(server, { type: 'level', level: 2 }), { run: 'r', seed: 7, levels: [1], message: '' })
  const won = await ask(server, { type: 'won', run: 'r', moves: [[1, 2]] })
  assert.deepEqual([won.added, won.levels], [1, [1, 2]])
  assert.match(won.message, /^\+1 point in your meter\. Win 488 more/)
  assert.equal(weeks.length, 2)
})

test('when nothing can be won the player is told why, and a lost connection never leaves the game waiting', async () => {
  const full = { left: 0, message: 'Your meter is full.' }
  const closed = { start: async () => ({ run: null, seed: null, levels: [1], week: full }), report: async () => { throw Object.assign(new Error('This game is over.'), { status: 409 }) } }
  assert.equal((await ask(closed, { type: 'level', level: 2 })).message, 'Your meter is full.')
  assert.equal((await ask(closed, { type: 'level', level: 1 })).message, '')
  assert.equal((await ask(closed, { type: 'won', run: 'r', moves: [] })).message, 'This game is over.')
  assert.match((await ask({ start: async () => { throw new TypeError('offline') } }, { type: 'level', level: 1 })).message, /check your internet/)
})

test('a won level is sent again when the connection fails, and not when the server refuses it', async () => {
  const waits = []
  const wait = async (ms) => { waits.push(ms) }
  const answers = [new TypeError('offline'), Object.assign(new Error('Something went wrong.'), { status: 500 }), { added: 0, runPoints: 1, levels: [4], week }]
  const won = await ask({ wait, report: async () => { const answer = answers.shift(); if (answer instanceof Error) throw answer; return answer } }, { type: 'won', run: 'r', moves: [] })
  assert.deepEqual([won.added, won.levels, waits.length], [1, [4], 2])
  let asked = 0
  const refused = await ask({ wait, report: async () => { asked += 1; throw Object.assign(new Error('This game is over.'), { status: 409 }) } }, { type: 'won', run: 'r', moves: [] })
  assert.deepEqual([refused.message, asked], ['This game is over.', 1])
  asked = 0
  const offline = await ask({ wait, report: async () => { asked += 1; throw new TypeError('offline') } }, { type: 'won', run: 'r', moves: [] })
  assert.deepEqual([asked, /check your internet/.test(offline.message)], [4, true])
})

test('a game with one prize a day tells at once when nothing can be won, and not when the prize was won', async () => {
  const full = { left: 0, message: 'Your meter is full.' }
  const at = async (now) => (await ask({ levels: async () => ({ levels: [], ...now }) }, { type: 'levels' })).message
  assert.deepEqual([await at({ done: false, week }), await at({ done: false, week: full }), await at({ done: true, week: full })], [undefined, 'Your meter is full.', undefined])
  assert.match(await at({ done: false, week: null }), /practice/)
  const won = await ask({ start: async () => ({ run: null, seed: null, levels: [3], week: full, done: true }) }, { type: 'level' })
  assert.deepEqual([won.done, won.message], [true, ''])
})

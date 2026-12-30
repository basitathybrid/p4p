import test from 'node:test'
import assert from 'node:assert/strict'
import { readDraft, saveDraft, writerOf } from './reportDrafts.js'

const store = () => { const kept = {}; return { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value } } }
const token = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`

test('an unfinished report comes back in its own chat, to its own writer', () => {
  const box = store()
  const me = writerOf(token({ sub: '5', role: 'supervisor', gameRoomId: 1 }))
  const other = writerOf(token({ sub: '6', role: 'supervisor', gameRoomId: 1 }))
  assert.notEqual(me, other)
  saveDraft(me, 'a', { call: { id: 3, askedBy: 'Sam' }, issue: 'Half a rep', actions: '' }, box)
  assert.deepEqual(readDraft(me, 'a', box), { call: { id: 3, askedBy: 'Sam' }, issue: 'Half a rep', actions: '' })
  assert.equal(readDraft(me, 'b', box), null)
  assert.equal(readDraft(other, 'a', box), null)
  saveDraft(me, 'a', { call: { id: 3 }, issue: ' ', actions: '' }, box)
  assert.equal(readDraft(me, 'a', box), null)
})

test('a broken token or store keeps nothing and breaks nothing', () => {
  assert.equal(writerOf('nonsense'), '')
  assert.equal(writerOf(null), '')
  const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full') } }
  assert.equal(readDraft('me', 'a', broken), null)
  saveDraft('me', 'a', { call: { id: 1 }, issue: 'x', actions: '' }, broken)
})

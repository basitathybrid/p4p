import test from 'node:test'
import assert from 'node:assert/strict'
import { hasSupportBox, joinMessages, withMarks } from './supportBox.js'

const at = (id, minutes, senderRole = 'supervisor', senderName = 'Ana') => ({ id, createdAtMs: minutes * 60000, senderRole, senderName })

test('a message is listed once, in order, and keeps the time it was first given', () => {
  const joined = joinMessages([at(2, 2), at(3, 3)], [{ ...at(3, 9), body: 'new' }, at(4, 4), at(1, 1)])
  assert.deepEqual(joined.map(({ id, createdAtMs }) => [id, createdAtMs / 60000]), [[1, 1], [2, 2], [3, 3], [4, 4]])
  assert.equal(joined[2].body, 'new')
})

test('nothing new gives the same list back, an answered form does not', () => {
  const current = joinMessages([], [{ ...at(1, 1), secondsAgo: 5, card: { kind: 'lost', answer: null } }])
  assert.equal(joinMessages(current, [{ ...at(1, 2), secondsAgo: 65, card: { kind: 'lost', answer: null } }]), current)
  assert.notEqual(joinMessages(current, [{ ...at(1, 2), card: { kind: 'lost', answer: { code: 'A' } } }]), current)
})

test('times stand over the first message and after an hour; names where the writer changes', () => {
  const marks = withMarks([at(1, 0), at(2, 1), at(3, 2, 'customer', 'Me'), at(4, 3, 'basic', 'Bo'), at(5, 90, 'basic', 'Bo')])
  assert.deepEqual(marks.map(({ pause, named, own }) => [pause, named, own]), [[true, true, false], [false, false, false], [false, true, true], [false, true, false], [true, true, false]])
})

test('the box needs our own chat switched on and no LiveChat', () => {
  assert.equal(hasSupportBox({ support_chat: true, live_chat: false }), true)
  assert.equal(hasSupportBox({ support_chat: true, live_chat: true }), false)
  assert.equal(hasSupportBox({ support_chat: false }), false)
  assert.equal(hasSupportBox({}), false, 'not known yet')
})

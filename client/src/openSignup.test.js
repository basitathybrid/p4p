import test from 'node:test'
import assert from 'node:assert/strict'
import { forgetSignup, keepSignup, openSignup } from './openSignup.js'

const box = () => {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key), items }
}

test('a sign-up waiting for its code is kept for half an hour, without a password', () => {
  const storage = box()
  assert.equal(openSignup(storage), null)
  keepSignup({ phone: '5555550100', signupKey: 'k', roomName: 'Room', password: 'secret' }, storage, 1000)
  assert.equal([...storage.items.values()].join().includes('secret'), false)
  assert.equal(openSignup(storage, 2000).phone, '5555550100')
  assert.equal(openSignup(storage, 1000 + 30 * 60 * 1000), null)
  assert.equal(storage.items.size, 0)
})

test('broken or blocked storage never breaks the page', () => {
  const storage = box()
  storage.setItem('p4p_open_signup', '{oops')
  assert.equal(openSignup(storage), null)
  assert.equal(openSignup(null), null)
  assert.doesNotThrow(() => { keepSignup({ phone: '1', signupKey: 'k' }, null); forgetSignup(null) })
})

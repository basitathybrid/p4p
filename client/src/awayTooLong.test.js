import test from 'node:test'
import assert from 'node:assert/strict'

const kept = new Map()
globalThis.window = {
  localStorage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) },
  location: { hostname: 'localhost', origin: 'http://localhost' },
}
const { isChat, leaveIfAway, wasAway } = await import('./awayTooLong.js')

const NOW = Date.UTC(2026, 11, 31, 18)
const minutes = (count) => String(NOW - count * 60000)
const signIn = (seenAt, more = {}) => {
  kept.clear()
  for (const [key, value] of Object.entries({ p4p_customer_token: 'token', p4p_customer_phone: 'phone', p4p_user_role: 'customer', p4p_passkey: '{"row":1,"id":"ab"}', p4p_seen_at: seenAt, p4p_supervisor_token: 'staff', ...more })) {
    if (value !== null) kept.set(key, value)
  }
}

test('half an hour away, not less; an unknown or changed clock is not away', () => {
  assert.equal(wasAway(minutes(29.9), NOW), false)
  assert.equal(wasAway(minutes(30), NOW), true)
  assert.equal(wasAway(null, NOW), false)
  assert.equal(wasAway(minutes(-600), NOW), false)
})

test('the player is signed out, staff on the same browser are not', () => {
  signIn(minutes(45))
  assert.equal(leaveIfAway(NOW), true)
  assert.equal(kept.has('p4p_customer_token'), false)
  assert.equal(kept.has('p4p_user_role'), false)
  assert.equal(kept.get('p4p_supervisor_token'), 'staff')
  assert.ok(kept.has('p4p_passkey'))
  signIn(minutes(45), { p4p_user_role: 'supervisor' })
  leaveIfAway(NOW)
  assert.equal(kept.get('p4p_user_role'), 'supervisor')
})

test('nobody without face or fingerprint sign-in here, or whose sign-in here is another player\'s', () => {
  for (const [seenAt, more] of [[minutes(5), {}], [minutes(45), { p4p_passkey: null }], [minutes(45), { p4p_passkey_other: '1' }], [minutes(45), { p4p_customer_token: null }]]) {
    signIn(seenAt, more)
    assert.equal(leaveIfAway(NOW), false)
    assert.equal(kept.get('p4p_customer_token'), more.p4p_customer_token === null ? undefined : 'token')
  }
})

test('only the chat is opened again after signing in', () => {
  assert.equal(isChat('/customer/chat?x=1'), true)
  assert.equal(isChat('/customer'), false)
  assert.equal(isChat(undefined), false)
})

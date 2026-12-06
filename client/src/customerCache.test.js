import test from 'node:test'
import assert from 'node:assert/strict'
import { forgetCustomerData, recallCustomerData, rememberCustomerData } from './customerCache.js'

function fakeStorage(token) {
  const values = { p4p_customer_token: token }
  return { getItem: (key) => values[key] ?? null, set: (value) => { values.p4p_customer_token = value } }
}

test('remembered account details come back for the same login only', () => {
  forgetCustomerData()
  const storage = fakeStorage('token-a')
  assert.equal(recallCustomerData('session', storage), null)
  rememberCustomerData('session', { pointsBalance: 100 }, storage)
  assert.deepEqual(recallCustomerData('session', storage), { pointsBalance: 100 })

  storage.set('token-b')
  assert.equal(recallCustomerData('session', storage), null, 'another login must not see the old account')

  storage.set(null)
  assert.equal(recallCustomerData('session', storage), null, 'logged out sees nothing')
  rememberCustomerData('session', { pointsBalance: 5 }, storage)
  storage.set('token-a')
  assert.deepEqual(recallCustomerData('session', storage), { pointsBalance: 100 }, 'nothing is saved while logged out')
})

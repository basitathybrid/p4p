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

test('banners stay for the next visit of the same login, and nothing personal does', () => {
  forgetCustomerData()
  const values = { p4p_customer_token: 'x'.repeat(30) + 'a' }
  const storage = { getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value } }
  rememberCustomerData('banners', { banners: [{ id: 1 }] }, storage)
  rememberCustomerData('session', { pointsBalance: 100 }, storage)
  forgetCustomerData() // the app is opened again
  assert.deepEqual(recallCustomerData('banners', storage), { banners: [{ id: 1 }] })
  assert.equal(recallCustomerData('session', storage), null)
  assert.doesNotMatch(JSON.stringify(values), /pointsBalance/)
  values.p4p_customer_token = 'x'.repeat(30) + 'b'
  assert.equal(recallCustomerData('banners', storage), null, 'not for another login')
  values.p4p_customer_token = 'x'.repeat(30) + 'a'
  values.p4p_kept_banners = '{broken'
  assert.equal(recallCustomerData('banners', storage), null)
})

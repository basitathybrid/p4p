import assert from 'node:assert/strict'
import test from 'node:test'
import { recallStaffData, rememberStaffData } from './staffMemory.js'

const storageWith = (values) => ({ getItem: (key) => values[key] ?? null })

test('Home is remembered for one sign-in only, so one game room never shows in another', () => {
  const values = { p4p_supervisor_token: 'room-1' }
  const storage = storageWith(values)
  rememberStaffData('supervisor', 'counts', { active: 5 }, storage)
  assert.deepEqual(recallStaffData('supervisor', 'counts', storage), { active: 5 })
  assert.equal(recallStaffData('basic', 'counts', storage), null)
  values.p4p_supervisor_token = 'room-2'
  assert.equal(recallStaffData('supervisor', 'counts', storage), null)
  delete values.p4p_supervisor_token
  assert.equal(recallStaffData('supervisor', 'counts', storage), null)
})

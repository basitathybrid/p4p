import assert from 'node:assert/strict'
import test from 'node:test'
import { auditLines, auditTone, dayText, plainWords, roleText, targetText } from './auditText.js'

test('details are read as plain lines, never as code', () => {
  assert.deepEqual(auditLines({ from: '12025550101', to: '12025550102' }), [{ name: 'Changed', from: '(202) 555-0101', to: '(202) 555-0102' }])
  assert.deepEqual(auditLines({ decision: 'approved' }), [{ name: 'Decision', value: 'approved' }])
  assert.deepEqual(auditLines('{"changes":{"playerId":{"from":"","to":1234567}}}'), [{ name: 'Player ID', from: 'empty', to: '1234567' }])
  assert.deepEqual(auditLines({ before: { silver: 1, gold: 2 }, after: { silver: 1, gold: 3 } }), [{ name: 'Gold', from: '2', to: '3' }])
  assert.deepEqual(auditLines({ bytes: 20480, on: true, list: ['a', 'b'], group: { title: 'x' } }), [
    { name: 'Picture size', value: '20 KB' }, { name: 'On', value: 'yes' }, { name: 'List', value: 'a, b' }, { name: 'Group', value: 'Title x' },
  ])
  assert.deepEqual(auditLines({ order: [10, 11] }), [])
  assert.deepEqual(auditLines({ from: ['magic-city'], to: ['play4poker'] }), [{ name: 'Changed', from: 'Magic city', to: '4 King Poker' }])
  assert.deepEqual(auditLines({ username: 'sam_lee', reason: 'threshold_update' }), [{ name: 'Username', value: 'sam_lee' }, { name: 'Reason', value: 'Threshold update' }])
  assert.deepEqual(auditLines({ thresholds: [{ name: 'Silver', minimum: 500 }, { name: 'Gold', minimum: 1000 }] }), [{ name: 'Thresholds', value: 'Silver 500, Gold 1000' }])
  assert.deepEqual(auditLines({}), [])
  assert.deepEqual(auditLines(null), [])
  assert.deepEqual(auditLines('not json'), [{ name: '', value: 'not json' }])
})

test('names, targets and colours', () => {
  assert.equal(plainWords('payfe_rewards_on'), 'PayFe rewards on')
  assert.equal(targetText({ targetType: 'customer', targetId: '12025550101' }), 'Player (202) 555-0101')
  assert.equal(targetText({ targetType: 'settings', targetId: 'daily_spin' }), 'Settings: Daily spin')
  assert.equal(targetText({ targetType: 'tier_configuration', targetId: null }), 'Tier configuration')
  assert.equal(roleText('basic'), 'Basic user')
  assert.equal(roleText('system'), '')
  assert.equal(auditTone('application_approved'), 'good')
  assert.equal(auditTone('birthday_id_rejected'), 'stop')
  assert.equal(auditTone('customer_profile_edited'), 'plain')
})

test('days are told in words when they are near', () => {
  const now = new Date(2026, 11, 30, 9)
  assert.equal(dayText(new Date(2026, 11, 30, 1), now), 'Today')
  assert.equal(dayText(new Date(2026, 11, 29, 23), now), 'Yesterday')
  assert.equal(dayText(new Date(2026, 11, 20, 23), now), 'Dec 20, 2026')
})

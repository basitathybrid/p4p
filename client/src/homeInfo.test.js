import test from 'node:test'
import assert from 'node:assert/strict'
import { HOME_INFO, LAUNCH_AT } from './data/homeInfo.js'
import { timeUntil } from './tierWelcome.js'

test('the home page explains its three options', () => {
  assert.deepEqual(HOME_INFO.map((item) => item.title), ['Games', 'Rewards', 'VIP Perks'])
  for (const item of HOME_INFO) assert.ok(item.icon && item.text.length > 60 && item.text.length < 200)
})

test('the launch countdown ends at midnight US Eastern, as January 1 begins', () => {
  assert.match(new Date(LAUNCH_AT).toLocaleString('en-US', { timeZone: 'America/New_York' }), /^1\/1\/2027, 12:00:00/)
  assert.deepEqual(timeUntil(LAUNCH_AT, Date.parse('2026-12-31T04:59:58Z')), { days: 1, hours: 0, minutes: 0, seconds: 2 })
  assert.equal(timeUntil(LAUNCH_AT, Date.parse(LAUNCH_AT)), null)
})

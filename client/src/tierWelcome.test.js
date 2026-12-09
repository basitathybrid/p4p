import test from 'node:test'
import assert from 'node:assert/strict'
import { welcomeFor, shortDate, elapsedPercent, daysLeftLabel } from './tierWelcome.js'

test('welcome month shows only when active and no tier was set by hand', () => {
  const welcome = { active: true, earnedTier: 'Silver' }
  assert.equal(welcomeFor({ tier_welcome: welcome }), welcome)
  assert.equal(welcomeFor({ tier_welcome: welcome, tier_override: 'Bronze' }), null)
  assert.equal(welcomeFor({ tier_welcome: { active: false } }), null)
  assert.equal(welcomeFor(null), null)
})

test('dates and progress', () => {
  assert.equal(shortDate('2027-01-10'), 'Jan 10')
  const welcome = { startedAt: '2026-12-10T00:00:00Z', endsAt: '2027-01-11T00:00:00Z' }
  assert.equal(elapsedPercent(welcome, Date.parse('2026-12-10T00:00:00Z')), 0)
  assert.equal(elapsedPercent(welcome, Date.parse('2026-12-26T00:00:00Z')), 50)
  assert.equal(elapsedPercent(welcome, Date.parse('2027-02-01T00:00:00Z')), 100)
  assert.equal(daysLeftLabel({ daysLeft: 1 }), '1 day left')
  assert.equal(daysLeftLabel({ daysLeft: 31 }), '31 days left')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { bannerStanding } from './miniGamesBanner.js'

test('the banner shows what was won of this week', () => {
  assert.deepEqual(bannerStanding({ week: { tier: 'Bronze', won: 375, limit: 500, left: 125, reason: null } }), { tier: 'Bronze', won: '375', limit: '500', percent: 75, text: 'Real bonus points available' })
  assert.equal(bannerStanding({ week: { tier: 'Gold', won: 1500, limit: 1500, reason: 'week' } }).text, 'All points won this week')
  assert.equal(bannerStanding({ week: { tier: 'Diamond', won: 1250, limit: 2500, reason: null } }).won, '1,250')
  assert.equal(bannerStanding({ week: { tier: 'Diamond', won: 1250, limit: 2500, reason: null } }).limit, '2,500')
})

test('it promises no points when none can be won', () => {
  for (const week of [{ tier: 'Bronze', won: 0, limit: 500, reason: 'locked' }, { tier: 'Bronze', won: 20, limit: 500, reason: 'bonus' }, null]) assert.doesNotMatch(bannerStanding({ week }).text, /available/)
  assert.equal(bannerStanding({ week: null }).limit, '')
  assert.equal(bannerStanding({ week: { tier: 'Bronze', won: 0, limit: 0, reason: 'week' } }).percent, 0)
})

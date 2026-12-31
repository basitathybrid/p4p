import test from 'node:test'
import assert from 'node:assert/strict'
import { bannerStanding, gamesPanel, timeLeft } from './miniGamesBanner.js'

const endsAt = '2027-01-04T00:00:00-05:00'
const now = Date.parse('2027-01-01T19:00:00-05:00')
const week = (changes) => ({ week: { tier: 'Bronze', limit: 500, target: 500, won: 0, claimed: 0, left: 500, ready: 0, reason: null, message: null, endsAt, nextTier: 'Silver', ...changes } })

test('the countdown goes to Monday 12 AM Eastern', () => {
  assert.equal(timeLeft(endsAt, now), '2 days 5 hrs')
  assert.equal(timeLeft(endsAt, Date.parse('2027-01-03T18:48:00-05:00')), '5 hrs 12 min')
  assert.equal(timeLeft(endsAt, Date.parse('2027-01-02T23:00:00-05:00')), '1 day 1 hr')
  assert.equal(timeLeft(endsAt, Date.parse('2027-01-03T23:59:10-05:00')), '1 min')
  assert.equal(timeLeft(endsAt, Date.parse('2027-01-05T00:00:00-05:00')), '0 min')
})

test('while the meter fills: how much, how long, and that it is all or nothing', () => {
  const panel = gamesPanel(week({ won: 120, left: 380 }), now)
  assert.deepEqual([panel.amount, panel.meter.won, panel.meter.target, panel.meter.percent, panel.ready, panel.title], ['500', '120', '500', 24, '', '2 days 5 hrs left'])
  assert.match(panel.text, /Win all 500 points to claim them.*Monday 12 AM ET/)
  assert.equal(gamesPanel(week({ won: 499, left: 1 }), now).meter.percent, 99)
})

test('a full meter shows the claim, then how to get more', () => {
  const full = gamesPanel(week({ won: 500, left: 0, ready: 500, reason: 'claim' }), now)
  assert.deepEqual([full.ready, full.meter.percent, full.title], ['500', 100, 'Your meter is full'])
  const maxed = gamesPanel(week({ won: 500, claimed: 500, left: 0, reason: 'week' }), now)
  assert.deepEqual([maxed.title, maxed.text, maxed.strong, maxed.amount], ['Bonus points maxed', 'Become a Silver Member to unlock more.', 'Silver Member', '500'])
  assert.equal(gamesPanel(week({ tier: 'Diamond', limit: 2500, target: 2500, won: 2500, claimed: 2500, left: 0, reason: 'week', nextTier: null }), now).text, 'New points in 2 days 5 hrs.')
  // Moved up after claiming: only the new part is still to win.
  assert.equal(gamesPanel(week({ tier: 'Silver', limit: 1000, target: 1000, won: 500, claimed: 500, left: 500 }), now).amount, '500')
})

test('it promises nothing that cannot be won', () => {
  assert.equal(gamesPanel(week({ left: 0, reason: 'locked', message: 'Load $25 in total.' }), now).title, 'Points are locked')
  assert.deepEqual([gamesPanel({ week: null }).meter, gamesPanel({ week: null }).amount], [null, ''])
  assert.equal(bannerStanding({ week: null }).limit, '')
})

test('the banner on Home', () => {
  assert.deepEqual(bannerStanding(week({ won: 375, left: 125 }), now), { tier: 'Bronze', won: '375', limit: '500', percent: 75, ready: '', count: '125', note: 'Points to reward', text: '2 days 5 hrs left' })
  assert.deepEqual(['count', 'note'].map((key) => bannerStanding(week({ won: 499, left: 1 }), now)[key]), ['1', 'Point to reward'])
  assert.equal(bannerStanding(week({ won: 500, left: 0, ready: 500, reason: 'claim' }), now).text, '500 points to claim')
  assert.equal(bannerStanding(week({ won: 500, claimed: 500, left: 0, reason: 'week' }), now).text, 'All points won this week')
  assert.equal(bannerStanding(week({ tier: 'Diamond', limit: 2500, target: 2500, won: 1250, left: 1250 }), now).won, '1,250')
  assert.equal(bannerStanding(week({ left: 0, reason: 'locked' }), now).text, 'Load $25 to unlock points')
  // It never counts points that cannot be won now.
  for (const [changes, note] of [[{ reason: 'locked' }, 'Points are locked'], [{ reason: 'bonus' }, 'Reach Silver for more'], [{ won: 500, claimed: 500, reason: 'week' }, 'Reward claimed'], [{ won: 500, ready: 500, reason: 'claim' }, 'Ready to claim']]) {
    const standing = bannerStanding(week({ left: 0, ...changes }), now)
    assert.deepEqual([standing.count, standing.note], ['', note])
  }
})

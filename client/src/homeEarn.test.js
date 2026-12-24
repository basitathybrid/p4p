import test from 'node:test'
import assert from 'node:assert/strict'
import { homeEarn } from './homeEarn.js'

const current = { amount: 12.5, tier: 'Silver', rateNow: 2, counting: true, limited: false, since: '2027-01-05', welcomeUntil: null }
const cashback = { enabled: true, due: 0, current }
const points = { tier: 'Silver', points: { Bronze: 100, Silver: 200, Gold: 300, Diamond: 500 }, minDeposit: 100, pointsPerDollar: 100 }

test('the home card shows the cashback and the points of the player\'s tier', () => {
  const card = homeEarn(cashback, points)
  assert.equal(card.who, 'Your Silver rewards')
  assert.deepEqual(card.tiles.map((tile) => [tile.big, tile.text, tile.note]), [
    ['2% cashback', 'on every deposit', '$12.50 earned since Jan 5'],
    ['200 points', 'on each $100+ deposit', 'Worth $2.00 in game credit'],
  ])
})

test('only what is switched on is shown, and nothing when both are off', () => {
  assert.equal(homeEarn(null, null), null)
  assert.equal(homeEarn({ enabled: false, due: 0, current: null }, null), null)
  assert.deepEqual(homeEarn(cashback, null).tiles.map((tile) => tile.key), ['cashback'])
  assert.deepEqual(homeEarn(null, points).tiles.map((tile) => tile.key), ['points'])
  assert.deepEqual(homeEarn({ enabled: false, due: 4, current: null }, null), { welcome: false, title: 'Cashback', who: '', tiles: [], waiting: '$4.00 is on its way to your game account.' })
})

test('Welcome Month has its own headline, with only what is switched on', () => {
  const welcome = { endsOn: '2027-01-31' }
  const diamond = { ...cashback, current: { ...current, tier: 'Diamond', rateNow: 5 } }
  const diamondPoints = { ...points, tier: 'Diamond' }
  const all = homeEarn(diamond, diamondPoints, welcome)
  assert.equal(all.title, '5% cashback on every deposit + 500 points on $100+ deposits')
  assert.equal(all.who, 'Diamond Welcome Month · until January 31')
  assert.equal(homeEarn(diamond, null, welcome).title, '5% cashback on every deposit')
  assert.equal(homeEarn(null, diamondPoints, welcome).title, '500 points on $100+ deposits')
  assert.equal(homeEarn(null, null, welcome), null)
  assert.equal(homeEarn(cashback, points, welcome).title, 'Deposit and earn', 'not for a tier held down by hand')
  const later = { ...diamond, current: { ...diamond.current, counting: false, startsOn: '2027-02-01' } }
  assert.equal(homeEarn(later, diamondPoints, welcome).title, '500 points on $100+ deposits', 'cashback has not started')
})

test('a later start and a reached limit are said', () => {
  assert.match(homeEarn({ ...cashback, current: { ...current, counting: false, startsOn: '2027-02-01' } }, null).tiles[0].note, /starts on February 1/)
  assert.match(homeEarn({ ...cashback, current: { ...current, limited: true, limit: 50, endsOn: '2027-02-04' } }, null).tiles[0].note, /limit of \$50/)
  // Small screens hide the other notes, never these two.
  assert.equal(homeEarn({ ...cashback, current: { ...current, limited: true, limit: 50, endsOn: '2027-02-04' } }, null).tiles[0].mustShow, true)
  assert.equal(homeEarn({ ...cashback, current: { ...current, counting: false, startsOn: '2027-02-01' } }, null).tiles[0].mustShow, true)
  assert.equal(homeEarn(cashback, null).tiles[0].mustShow, false)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { staffStats } from './staffSummary.js'

test('staff boxes show the real counts and shares', () => {
  const stats = staffStats({ signups: 8, approved: 6, tiers: { Bronze: 3, Silver: 0, Gold: 0, Diamond: 3 } })
  assert.deepEqual(stats.map((stat) => stat.value), ['6', '3', '0', '0', '3'])
  assert.equal(stats[0].percent, '75% of sign-ups')
  assert.equal(stats[4].percent, '50% of approved')
})

test('no numbers yet shows a dash, and an empty room shows 0', () => {
  assert.deepEqual(staffStats(null).map((stat) => stat.value), ['—', '—', '—', '—', '—'])
  const empty = staffStats({ signups: 0, approved: 0, tiers: { Bronze: 0, Silver: 0, Gold: 0, Diamond: 0 } })
  assert.equal(empty[0].value, '0')
  assert.equal(empty[1].percent, '0% of approved')
})

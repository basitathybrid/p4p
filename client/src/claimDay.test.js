import test from 'node:test'
import assert from 'node:assert/strict'
import { claimHint, claimHours, isClaimOpen, timeLeft } from './claimDay.js'

const at = (iso) => Date.parse(iso)
const closed = { day: 1, open: false, opensAt: '2027-01-04T10:00:00.000Z', closesAt: null }
const open = { day: 1, open: true, opensAt: '2027-01-11T10:00:00.000Z', closesAt: '2027-01-05T10:00:00.000Z' }

test('the page opens and closes by itself at 5 AM', () => {
  assert.equal(isClaimOpen(closed, at('2027-01-04T09:59:59Z')), false)
  assert.equal(isClaimOpen(closed, at('2027-01-04T10:00:00Z')), true)
  assert.equal(isClaimOpen(open, at('2027-01-05T09:59:59Z')), true)
  assert.equal(isClaimOpen(open, at('2027-01-05T10:00:00Z')), false)
  assert.equal(isClaimOpen({ day: null, open: true }), true)
})

test('how long until it opens', () => {
  assert.equal(claimHint(closed, at('2027-01-01T20:00:00Z')), 'Opens in 2d 14h')
  assert.equal(timeLeft(closed.opensAt, at('2027-01-04T07:55:00Z')), '2h 5m')
  assert.equal(timeLeft(closed.opensAt, at('2027-01-04T09:59:50Z')), '1m')
  assert.equal(claimHint(open, at('2027-01-04T12:00:00Z')), 'Open now')
  assert.deepEqual([claimHint(null), claimHint({ day: null, open: true })], ['', ''])
  assert.equal(claimHours(6), 'Saturday 5 AM to Sunday 5 AM Eastern time')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanReferralCode, forgetReferralCode, linkedReferralCode, referralLink, regularText, rewardSummary, settingsProblem, smallPrint, stageText } from './referrals.js'

const storage = () => {
  const kept = new Map()
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) }
}

test('a share link carries the room and the code, and the sign-up page reads it back', () => {
  const link = referralLink('https://example.test', '6326749', 'ABC2345')
  assert.equal(link, 'https://example.test/signup?room=6326749&ref=ABC2345')
  const tab = storage()
  assert.equal(linkedReferralCode(new URL(link).search, tab), 'ABC2345')
  // Kept while looking around in the same tab, and forgotten after signing up.
  assert.equal(linkedReferralCode('', tab), 'ABC2345')
  forgetReferralCode(tab)
  assert.equal(linkedReferralCode('', tab), '')
})

test('typed codes are tidied', () => {
  assert.equal(cleanReferralCode(' abc-2345 '), 'ABC2345')
  assert.equal(cleanReferralCode(null), '')
})

test('the offer follows the room settings', () => {
  assert.equal(rewardSummary({ minDeposit: 20, inviterReward: 5, friendReward: 5 }), 'You both get $5 when your friend deposits $20')
  assert.equal(rewardSummary({ minDeposit: 20, inviterReward: 5, friendReward: 0 }), 'You get $5 when your friend deposits $20')
  assert.equal(rewardSummary({ requireId: true, minDeposit: 50, inviterReward: 5, friendReward: 0 }), 'You get $5 when your friend verifies their ID and deposits $50')
  assert.match(smallPrint({ monthlyLimit: 1 }), /approves each reward.*up to 1 friend a month/)
})

test('players are told whether they count as a regular player', () => {
  assert.equal(regularText(0, 0), null)
  assert.equal(regularText(3, 3).ok, true)
  assert.match(regularText(1, 3).text, /3 deposits in the last 30 days\. You have 1/)
})

test('each stage has plain words', () => {
  const rules = { minDeposit: 20 }
  assert.equal(stageText({ stage: 'needs_id' }, rules).label, 'Needs to verify their ID')
  assert.equal(stageText({ stage: 'approved' }, rules).label, 'Needs $20 in deposits')
  assert.equal(stageText({ stage: 'review' }, rules).label, 'Reward being reviewed')
  assert.equal(stageText({ stage: 'review' }, rules, { staff: true }).label, 'Needs your approval')
  assert.equal(stageText({ stage: 'rewarded', dollars: 5 }, rules).label, 'You earned $5')
  assert.equal(stageText({ stage: 'blocked' }, rules).label, 'Not counted')
  assert.equal(stageText({ stage: 'blocked' }, rules, { staff: true }).label, 'Blocked')
})

test('the settings form catches bad values', () => {
  const good = { minDeposit: '20', inviterReward: '5', friendReward: '5', monthlyLimit: '3', regularDeposits: '3' }
  assert.equal(settingsProblem(good), '')
  assert.match(settingsProblem({ ...good, minDeposit: '' }), /Minimum deposit/)
  assert.match(settingsProblem({ ...good, monthlyLimit: '0' }), /Monthly limit/)
  assert.match(settingsProblem({ ...good, inviterReward: '0', friendReward: '0' }), /Give a reward/)
})

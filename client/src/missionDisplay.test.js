import test from 'node:test'
import assert from 'node:assert/strict'
import { compareMissions, missionIcon, missionPercent, missionPicture, missionReward, missionStatus, missionsDoneText } from './missionDisplay.js'

test('login streaks always come last, other missions by requirement', () => {
  const missions = [
    { title: '5 tx', missionType: 'Transaction Count', target: 5 },
    { title: '3-day streak', missionType: 'Login Streak', target: 3 },
    { title: '1-day streak', missionType: 'Login Streak', target: 1 },
    { title: '2 tx', missionType: 'Transaction Count', target: 2 },
    { title: '1 tx', missionType: 'Transaction Count', target: 1 },
  ]
  assert.deepEqual(missions.sort(compareMissions).map((mission) => mission.title), ['1 tx', '2 tx', '5 tx', '1-day streak', '3-day streak'])
})

test('mission icons match the mission type', () => {
  assert.equal(missionIcon({ missionType: 'Login Streak' }), 'calendar')
  assert.equal(missionIcon({ missionType: 'Transaction Count' }), 'coins')
})

test('Active, Power and Legendary Player missions get their own picture by name', () => {
  assert.equal(missionPicture({ title: 'Active Player' }), 'active')
  assert.equal(missionPicture({ title: 'POWER  player' }), 'power')
  assert.equal(missionPicture({ title: 'Legendary Player!' }), 'legendary')
  assert.equal(missionPicture({ title: 'Complete one transaction' }), null)
  assert.equal(missionPicture({ title: 'Inactive Player' }), null)
  assert.equal(missionPicture({}), null)
})

test('a comment reward comes first, has its own picture and says what to do', () => {
  const comment = { missionType: 'Comment', title: "Comment on Power Player's post", target: 1 }
  assert.deepEqual([{ missionType: 'Transaction Count', target: 1 }, comment].sort(compareMissions)[0], comment)
  assert.equal(missionPicture(comment), 'comment')
  assert.equal(missionStatus(comment), 'Comment now')
  assert.equal(missionStatus({ ...comment, completed: true }), 'Completed')
  assert.equal(missionStatus({ missionType: 'Login Streak' }), 'In Progress')
})

import { streakCardLine } from './missionDisplay.js'

test('login streak cards explain where the customer is in the cycle', () => {
  const three = (progress, completed = false) => ({ missionType: 'Login Streak', target: 3, progress, completed, reward: '200 points' })
  const one = (completed) => ({ missionType: 'Login Streak', target: 1, progress: completed ? 1 : 0, completed, reward: '100 points' })

  assert.equal(streakCardLine(three(0), { hasLoginHistory: false }), 'Log in 3 days in a row to earn 200 points')
  assert.equal(streakCardLine(three(1), { loggedInToday: true, loginStreak: 1 }), 'Day 1 of 3 · reward in 2 more days')
  assert.equal(streakCardLine(three(2), { loggedInToday: true, loginStreak: 2 }), 'Day 2 of 3 · reward in 1 more day')
  assert.equal(streakCardLine(three(2), { loggedInToday: false, loginStreak: 2 }), 'Day 2 of 3 · log in today to keep your streak')
  assert.equal(streakCardLine(three(3, true), { loggedInToday: true, loginStreak: 3 }), 'Earned today · new cycle starts tomorrow')
  assert.equal(streakCardLine(three(0), { loggedInToday: false, loginStreak: 3, hasLoginHistory: true }), 'Log in today to start your next 3-day cycle')
  assert.equal(streakCardLine(three(0), { loggedInToday: false, loginStreak: 0, hasLoginHistory: true }), 'Streak reset · log in today to start again')
  assert.equal(streakCardLine(one(false), {}), 'Log in today to earn 100 points')
  assert.equal(streakCardLine(one(true), { loggedInToday: true }), 'Earned today · log in tomorrow to earn it again')
  assert.equal(streakCardLine(three(3), { loggedInToday: false, loginStreak: 4, hasLoginHistory: true }), 'Log in today to earn 200 points')
  assert.equal(streakCardLine({ missionType: 'Transaction Count', target: 3, progress: 1 }), '')
})

test('the pop-up after the Daily Spin: how full each bar is and what it says', () => {
  assert.equal(missionPercent({ progress: 25, target: 100 }), 25)
  assert.equal(missionPercent({ progress: 300, target: 100 }), 100)
  assert.equal(missionPercent({ progress: 0, target: 100, completed: true }), 100)
  assert.equal(missionPercent({ progress: 5, target: 0 }), 0)
  assert.equal(missionReward('1,000 points'), '+1,000 Points')
  const [done, open] = [{ completed: true }, { completed: false }]
  assert.match(missionsDoneText([open, open]), /Finish them today/)
  assert.match(missionsDoneText([done, open]), /^1 of 2 done/)
  assert.match(missionsDoneText([done, done]), /^All done/)
  assert.match(missionsDoneText([done]), /^Done for today/)
})

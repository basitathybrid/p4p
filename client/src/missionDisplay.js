const isLoginStreak = (mission) => mission?.missionType === 'Login Streak'
// "First 100 to comment on this post": it opens the post.
const isComment = (mission) => mission?.missionType === 'Comment'

export const missionStatus = (mission, open = 'In Progress') => (isComment(mission) && !mission.completed ? 'Comment now' : mission.completed ? 'Completed' : open)

// "50 points" -> "+50 Points", as on the gold label.
export function missionReward(reward) {
  const points = String(reward || '').match(/\d[\d,]*/)?.[0]
  return points ? `+${points} Points` : String(reward || '')
}

export function missionPercent({ completed, progress, target }) {
  if (completed) return 100
  return Number(target) > 0 ? Math.min(100, Math.max(0, ((Number(progress) || 0) / Number(target)) * 100)) : 0
}

export function missionsDoneText(missions) {
  const done = missions.filter((mission) => mission.completed).length
  if (done === missions.length) return missions.length === 1 ? 'Done for today. Great job!' : 'All done for today. Great job!'
  return done ? `${done} of ${missions.length} done. Keep going!` : 'Finish them today to earn more points.'
}

// Gold coin symbols that match the mission: coins for transaction missions, a calendar for login streaks.
export function missionIcon(mission) {
  return isLoginStreak(mission) ? 'calendar' : 'coins'
}

// Active, Power and Legendary Player missions have their own pictures. Supervisors name the
// missions, so the picture goes by the name; any other name keeps the coin symbol.
export function missionPicture(mission) {
  if (isComment(mission)) return 'comment'
  const match = /\b(active|power|legendary)\s+player\b/i.exec(mission?.title || '')
  return match ? match[1].toLowerCase() : null
}

// Mission lists show comment rewards first (they run out), then transaction missions, smallest requirement first, and login streaks always last.
export function compareMissions(left, right) {
  return (Number(isComment(right)) - Number(isComment(left)))
    || (Number(isLoginStreak(left)) - Number(isLoginStreak(right)))
    || (Number(left.target) - Number(right.target))
}

const dayWord = (count) => `${count} more day${count === 1 ? '' : 's'}`

// The status line on a login streak card. A streak mission pays when the customer has logged in
// `target` days in a row, then starts a new cycle the next day. Days run 5 AM to 5 AM ET.
// streak: { loggedInToday, loginStreak, hasLoginHistory } from the missions response.
export function streakCardLine(mission, streak = {}) {
  if (!isLoginStreak(mission)) return ''
  const target = Number(mission.target) || 1
  const progress = Math.min(Number(mission.progress) || 0, target)
  const reward = mission.reward || 'points'

  if (target === 1) {
    return mission.completed
      ? 'Earned today · log in tomorrow to earn it again'
      : `Log in today to earn ${reward}`
  }
  if (mission.completed) return 'Earned today · new cycle starts tomorrow'
  // A new mission the current streak already covers: today's visit pays it.
  if (progress >= target) return `Log in today to earn ${reward}`
  if (progress > 0 && streak.loggedInToday) return `Day ${progress} of ${target} · reward in ${dayWord(target - progress)}`
  if (progress > 0) return `Day ${progress} of ${target} · log in today to keep your streak`
  // No days counted for this mission. Still on a streak means the last cycle just finished.
  if (Number(streak.loginStreak) > 0) return `Log in today to start your next ${target}-day cycle`
  if (streak.hasLoginHistory) return 'Streak reset · log in today to start again'
  return `Log in ${target} days in a row to earn ${reward}`
}

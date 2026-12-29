// The words for Damian's two rules on free rewards (server/bonusRules.js decides).
import { formatMoney } from './promos.js'

// What a player reads: { tone, title, text, percent } or null when there is nothing to say.
// where: 'home' (only when nothing free is possible now), 'rewards', or 'claims' (only the lock).
export function bonusNotice(bonus, where = 'rewards') {
  if (!bonus) return null
  if (!bonus.unlocked) {
    const toGo = Math.max(0.01, bonus.needed - bonus.loaded)
    return {
      tone: 'locked', percent: Math.min(100, (bonus.loaded / bonus.needed) * 100), count: `${formatMoney(bonus.loaded)} of ${formatMoney(bonus.needed)}`,
      title: where === 'claims' ? `Load ${formatMoney(toGo)}${bonus.loaded ? ' more' : ''} to unlock claims` : `Load ${formatMoney(toGo)}${bonus.loaded ? ' more' : ''} to unlock free rewards`,
      text: where === 'claims' ? 'Your points are safe and stay in your balance.' : 'Bonus points, birthday freeplay and claims.',
    }
  }
  if (where === 'claims' || bonus.limit === null) return null
  const percent = Math.min(100, (bonus.used / bonus.limit) * 100)
  const count = `${formatMoney(Math.min(bonus.used, bonus.limit))} of ${formatMoney(bonus.limit)} used`
  if (bonus.left === 0) return { tone: 'full', percent: 100, count, title: 'You got all your free rewards this month', text: 'More next month, or reach Silver for no limit.' }
  if (where === 'home') return null
  return { tone: 'open', percent, count, title: `${formatMoney(bonus.left)} of free rewards left this month`, text: 'Bronze limit. Reach Silver for no limit.' }
}

// The same for staff, in a player's record.
export function bonusForStaff(bonus) {
  if (!bonus.unlocked) return { tone: 'locked', title: 'Locked', text: `Loaded ${formatMoney(bonus.loaded)} of the ${formatMoney(bonus.needed)} needed. No bonus points, birthday freeplay or claims yet.` }
  const limit = bonus.limit === null ? `${bonus.tier} has no monthly limit.` : `Bronze: ${formatMoney(bonus.used)} of ${formatMoney(bonus.limit)} used this month.`
  return { tone: 'open', title: bonus.byHand ? `Unlocked by ${bonus.unlockedBy || 'staff'}` : 'Unlocked', text: `Loaded ${formatMoney(bonus.loaded)} in total. ${limit}` }
}

// In the birthday list, beside the amount: why it cannot be given, or how much can.
export function birthdayLimit(bonus) {
  if (!bonus) return null
  if (!bonus.unlocked) return { stop: true, text: `Locked: loaded ${formatMoney(bonus.loaded)} of ${formatMoney(bonus.needed)}` }
  if (bonus.left === null) return null
  return bonus.left === 0 ? { stop: true, text: `Bronze: this month's ${formatMoney(bonus.limit)} is used` } : { stop: false, text: `Bronze: up to ${formatMoney(bonus.left)}` }
}

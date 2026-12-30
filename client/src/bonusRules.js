// The words for Damian's two rules on free rewards (server/bonusRules.js decides).
import { formatMoney } from './promos.js'

const dayText = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
// The Bronze limit runs for 30 days from the player's sign-up day, again and again.
const againOn = ({ resetsOn }) => (resetsOn ? `Starts again on ${dayText(resetsOn)}` : 'Starts again every 30 days')

// What a player reads: { tone, title, text, strong, resets, count, percent } or null when there is nothing
// to say. `strong` ends the text and stands out; `resets` is when the 30 days start again.
// where: 'home' (only when nothing free is possible now), 'rewards', or 'claims' (only the lock).
export function bonusNotice(bonus, where = 'rewards') {
  if (!bonus) return null
  if (!bonus.unlocked) {
    const toGo = `${formatMoney(Math.max(0.01, bonus.needed - bonus.loaded))}${bonus.loaded ? ' more' : ''}`
    return {
      tone: 'locked', percent: Math.min(100, (bonus.loaded / bonus.needed) * 100), count: `${formatMoney(bonus.loaded)} of ${formatMoney(bonus.needed)}`,
      title: where === 'claims' ? 'Claims locked' : 'Free rewards locked', resets: '',
      text: where === 'claims' ? 'Your points are safe. Unlock claims:' : 'Unlock points, birthday freeplay and claims:', strong: `Load ${toGo}.`,
    }
  }
  if (where === 'claims' || bonus.limit === null) return null
  const base = {
    percent: Math.min(100, (bonus.used / bonus.limit) * 100), strong: 'Silver Member.',
    count: `${formatMoney(Math.min(bonus.used, bonus.limit))} of ${formatMoney(bonus.limit)} used`,
    resets: bonus.resetsOn ? `Resets ${dayText(bonus.resetsOn)}` : 'Resets every 30 days',
  }
  if (bonus.left === 0) return { ...base, tone: 'full', percent: 100, title: 'Bonus points maxed', text: 'Unlock more by becoming a' }
  if (where === 'home') return null
  return { ...base, tone: 'open', title: `${formatMoney(bonus.left)} of rewards left`, text: 'No limit once you are a' }
}

// The same for staff, in a player's record.
export function bonusForStaff(bonus) {
  if (!bonus.unlocked) return { tone: 'locked', title: 'Locked', text: `Loaded ${formatMoney(bonus.loaded)} of the ${formatMoney(bonus.needed)} needed. No bonus points, birthday freeplay or claims yet.` }
  const limit = bonus.limit === null ? `${bonus.tier} has no limit.` : `Bronze: ${formatMoney(bonus.used)} of ${formatMoney(bonus.limit)} used. ${againOn(bonus)}.`
  return { tone: 'open', title: bonus.byHand ? `Unlocked by ${bonus.unlockedBy || 'staff'}` : 'Unlocked', text: `Loaded ${formatMoney(bonus.loaded)} in total. ${limit}` }
}

// In the birthday list, beside the amount: why it cannot be given, or how much can.
export function birthdayLimit(bonus) {
  if (!bonus) return null
  if (!bonus.unlocked) return { stop: true, text: `Locked: loaded ${formatMoney(bonus.loaded)} of ${formatMoney(bonus.needed)}` }
  if (bonus.left === null) return null
  return bonus.left === 0 ? { stop: true, text: `Bronze: ${formatMoney(bonus.limit)} used. ${againOn(bonus)}` } : { stop: false, text: `Bronze: up to ${formatMoney(bonus.left)}` }
}

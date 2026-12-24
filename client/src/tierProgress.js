import { formatCashback, formatDeposits } from './cashback.js'
import { depositPointsText } from './depositPoints.js'
import { shortDate } from './tierWelcome.js'

// Where a player stands in their current period (30 days unless the game room
// set another length). Everyone is at least Bronze, so the first tier
// is never "to go". The server ends the period; period_ends is its last day.
export function tierProgress(usage) {
  const volume = Number(usage?.period_volume || 0)
  const tiers = (usage?.tier_thresholds || []).map((tier, index) => ({ name: tier.name, minimum: index === 0 ? 0 : Number(tier.minimum) }))
  const byName = tiers.findIndex((tier) => tier.name === usage?.original_reward_tier)
  const current = byName >= 0 ? byName : tiers.findLastIndex((tier) => tier.minimum <= volume)
  const next = tiers[current + 1] || null
  const minimum = tiers[current]?.minimum || 0
  const days = usage?.period_days || 30
  return {
    volume,
    days,
    tiers,
    next,
    toGo: next ? Math.max(0, Math.round((next.minimum - volume) * 100) / 100) : 0,
    percent: next ? Math.min(100, Math.max(0, ((volume - minimum) / (next.minimum - minimum)) * 100)) : 100,
    periodText: usage?.period_ends
      ? `Your ${days} days end on ${shortDate(usage.period_ends)}. Then deposits start again from $0.`
      : `Your ${days} days start with your next deposit.`,
  }
}

// "How tiers work" on the player's Tiers page: [{ icon, title, text }], in plain words and only
// what is true for this player and game room. `cashback` is the player's current cashback, if
// it is on, and `points` their points on big deposits.
export function tierGuide(usage, { cashback = null, points = null, loungeOn = false } = {}) {
  const tier = usage?.original_reward_tier || 'Bronze'
  const welcome = usage?.tier_welcome?.active ? usage.tier_welcome : null
  const names = loungeOn ? ' Your tier also shows next to your name in the Game Lounge.' : ''
  const days = usage?.period_days || 30
  const nextDays = usage?.next_period_days || days
  const guide = []

  if (!cashback) {
    guide.push({ icon: 'crown', title: 'What your tier does', text: `Your tier shows how active you are in your game room.${loungeOn ? ' Everyone sees it next to your name in the Game Lounge.' : ''}` })
  } else if (!cashback.counting) {
    guide.push({ icon: 'money', title: 'What your tier does', text: `It sets how much cashback you get on every deposit. The higher your tier, the more you get back. Cashback starts on ${shortDate(cashback.startsOn)}.${names}` })
  } else if (cashback.welcomeUntil) {
    guide.push({ icon: 'money', title: 'What your tier does', text: `It sets how much cashback you get on every deposit. During Welcome Month that is ${cashback.rateNow}%: ${formatCashback(cashback.rateNow)} for every $100. After it, the tier your deposits earned decides.${names}` })
  } else {
    guide.push({ icon: 'money', title: 'What your tier does', text: `It sets how much cashback you get on every deposit. You're ${cashback.tier}, so you get ${cashback.rateNow}% back: ${formatCashback(cashback.rateNow)} for every $100.${names}` })
  }

  if (points?.perDollar[points.tier] > 0) {
    guide.push({ icon: 'star', title: `Points on ${formatDeposits(points.minDeposit)} deposits`, text: `One deposit of ${formatDeposits(points.minDeposit)} or more also gives you points, on top of Daily Missions. ${welcome && !usage.tier_override ? depositPointsText(points).replace(/^You're \w+:/, 'During Welcome Month everyone gets the Diamond points:') : depositPointsText(points)}` })
  }

  if (usage?.tier_override) {
    guide.push({ icon: 'user', title: 'Your tier right now', text: `Your game room has set your tier to ${usage.tier_override}. Ask your game room if you have a question about it.` })
    return guide
  }

  guide.push({ icon: 'trophy', title: 'How you move up', text: 'Every completed deposit to your game room adds up. As soon as your total reaches the next tier, you move up.' })
  if (welcome) {
    guide.push({ icon: 'gift', title: 'Welcome Month', text: `Everyone is Diamond until ${shortDate(welcome.endsOn)}. What you deposit until then decides your own tier, and you keep it until ${shortDate(welcome.tierUntil)}.` })
  } else {
    guide.push({ icon: 'history', title: `Your ${days} days`, text: usage?.period_ends
      ? `Your deposits add up until ${shortDate(usage.period_ends)}, the last day of your ${days} days.`
      : `They start with your next deposit. Everything you deposit in those ${days} days adds up.` })
  }
  guide.push({ icon: 'refresh', title: welcome ? 'After that' : `After ${days} days`, text: `Your total goes back to $0${tier === 'Bronze' && !welcome ? '' : ' and you start again at Bronze'}. Your next deposit starts a new ${nextDays} days. Your points${cashback ? ' and the cashback you earned' : ''} stay yours.` })
  return guide
}

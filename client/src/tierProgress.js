import { formatCashback } from './cashback.js'
import { formatDollars } from './homeStats.js'
import { shortDate, welcomeName, welcomeTier } from './tierWelcome.js'

// Where a player stands in their current period (30 days unless the game room
// set another length). Everyone is at least Bronze, so the first tier
// is never "to go". A tier is kept until period_ends, its last day; what was deposited since it began
// (period_renew) decides the next days. `keep` is what is left to deposit to stay on it, 0 once done.
export function tierProgress(usage) {
  const volume = Number(usage?.period_volume || 0)
  const tiers = (usage?.tier_thresholds || []).map((tier, index) => ({ name: tier.name, minimum: index === 0 ? 0 : Number(tier.minimum) }))
  const byName = tiers.findIndex((tier) => tier.name === usage?.original_reward_tier)
  const current = byName >= 0 ? byName : tiers.findLastIndex((tier) => tier.minimum <= volume)
  const next = tiers[current + 1] || null
  // Days that began with a tier from the days before start from $0.
  const minimum = Math.min(tiers[current]?.minimum || 0, volume)
  const days = usage?.period_days || 30
  const keep = current > 0 && usage?.period_ends ? Math.max(0, Math.round((tiers[current].minimum - Number(usage.period_renew || 0)) * 100) / 100) : null
  const ends = shortDate(usage?.period_ends)
  return {
    volume,
    days,
    tiers,
    next,
    keep,
    toGo: next ? Math.max(0, Math.round((next.minimum - volume) * 100) / 100) : 0,
    percent: next ? Math.min(100, Math.max(0, ((volume - minimum) / (next.minimum - minimum)) * 100)) : 100,
    periodText: !usage?.period_ends ? `Your ${days} days start with your next deposit.`
      : keep === null ? `Your ${days} days end on ${ends}. Then deposits start again from $0.`
        : keep === 0 ? `You keep ${tiers[current].name} until ${ends}, and you have already earned it for the days after that.`
          : `You keep ${tiers[current].name} until ${ends}. Deposit ${formatDollars(keep)} more by then to stay ${tiers[current].name}.`,
  }
}

// "How tiers work" on the player's Tiers page: [{ icon, title, text }], in plain words and only
// what is true for this player and game room. `cashback` is the player's current cashback, if
// it is on.
export function tierGuide(usage, { cashback = null, loungeOn = false } = {}) {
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
    guide.push({ icon: 'money', title: 'What your tier does', text: `It sets how much cashback you get on every deposit. You're ${cashback.tier}, so you get ${cashback.rateNow}% back in points: ${formatCashback(cashback.rateNow)} for every $100.${names}` })
  }

  if (usage?.tier_override) {
    guide.push({ icon: 'user', title: 'Your tier right now', text: `Your game room has set your tier to ${usage.tier_override}. Ask your game room if you have a question about it.` })
    return guide
  }

  guide.push({ icon: 'trophy', title: 'How you move up', text: 'Every completed deposit to your game room adds up. As soon as your total reaches the next tier, you move up, and you keep that tier for ' + `${nextDays} days from that day.` })
  // A free tier that only lifts the player: their own days go on underneath.
  if (welcome && !welcome.tierUntil) {
    guide.push({ icon: 'gift', title: welcomeName(welcome), text: `You are ${welcomeTier(welcome)} for free until ${shortDate(welcome.endsOn)}. Your deposits count as always, so you can earn a higher tier too.` })
  }
  if (welcome?.tierUntil) {
    guide.push({ icon: 'gift', title: 'Welcome Month', text: `You are Diamond until ${shortDate(welcome.endsOn)}. What you deposit until then decides your own tier, and you keep it until ${shortDate(welcome.tierUntil)}.` })
    guide.push({ icon: 'refresh', title: 'After that', text: `What you deposit in each ${nextDays} days decides your tier for the next ${nextDays}. Your points${cashback ? ', with the cashback in them,' : ''} stay yours.` })
    return guide
  }
  if (tier === 'Bronze') {
    guide.push({ icon: 'history', title: `Your ${days} days`, text: usage?.period_ends
      ? `Your deposits add up until ${shortDate(usage.period_ends)}, the last day of your ${days} days. If you are still Bronze then, your total goes back to $0 and your next deposit starts a new ${nextDays} days.`
      : `They start with your next deposit. Everything you deposit in those ${days} days adds up.` })
  } else {
    guide.push({ icon: 'history', title: `Keeping ${tier}`, text: tierProgress(usage).periodText })
  }
  guide.push({ icon: 'refresh', title: `The next ${nextDays} days`, text: `What you deposit while you have a tier decides your next ${nextDays} days: enough for the same tier, and you keep it. Less, and you move down, but never before your days are over. Every deposit counts once. Your points${cashback ? ', with the cashback in them,' : ''} stay yours.` })
  return guide
}

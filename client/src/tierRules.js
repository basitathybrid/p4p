import { formatDollars } from './homeStats.js'
import { shortDate } from './tierWelcome.js'

// How tiers work, as server/tierPeriod.js and server/tierWelcome.js do it (Damian's rolling 30 days,
// 2026-12-30). One text for everyone, with the game room's own amounts and days, so players and staff
// always read the same rules. `staff`: written about "a player" instead of "you".

const addDays = (day, number) => new Date(Date.parse(`${day}T12:00:00Z`) + number * 86400000).toISOString().slice(0, 10)
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

export function tierRules({ days = 30, tiers = [], rates = null, staff = false }) {
  const paid = tiers.filter((tier) => Number(tier.minimum) > 0)
  if (!paid.length) return { rules: [], example: null }
  const money = (tier) => formatDollars(Number(tier.minimum))
  const rules = [
    { icon: 'trophy', title: 'Deposits set the tier', text: `${staff ? "A player's" : 'Your'} completed deposits to ${staff ? 'the' : 'your'} game room add up: ${list(paid.map((tier) => `${tier.name} from ${money(tier)}`))}.` },
    { icon: 'bolt', title: 'Moving up happens at once', text: `The moment the total reaches the next tier, ${staff ? 'the player has' : 'you have'} it, with ${days} new days from that day.` },
    { icon: 'shield', title: `A tier stays for ${days} days`, text: `${staff ? 'Nobody loses' : 'You never lose'} a tier before its ${days} days are over.` },
    { icon: 'refresh', title: `The next ${days} days are earned in these ${days}`, text: `What ${staff ? 'a player deposits' : 'you deposit'} after reaching a tier decides the next ${days} days. Enough for the same tier: ${staff ? 'they keep' : 'you keep'} it. Less: ${staff ? 'they move' : 'you move'} down to the tier that was reached.` },
    { icon: 'history', title: 'Then the total starts again from $0', text: `Every ${days} days start fresh, so a deposit counts once${staff ? '' : '. Your points stay yours'}. Still Bronze when the ${days} days end? The next deposit starts new ones.` },
{ icon: 'gift', title: 'Free tiers', text: `A free tier lifts ${staff ? 'each player for their' : 'you for your'} own free days, and deposits go on counting. The Diamond Welcome Month is different: ${staff ? 'everyone is' : 'you are'} Diamond, deposits start from $0, and what ${staff ? 'a player deposits' : 'you deposit'} in it decides ${staff ? 'their' : 'your'} tier for the next ${days} days.` },
  ]
  if (rates) rules.push({ icon: 'money', title: 'Cashback follows the tier', text: `${list(tiers.filter((tier) => Number(rates[tier.name]) > 0).map((tier) => `${tier.name} ${Number(rates[tier.name])}%`))} back on every deposit, straight into ${staff ? "the player's" : 'your'} points.` })

  // Reached on January 5, with the second tier from the top, or the only one.
  const at = Math.max(0, paid.length - 2)
  const [tier, below] = [paid[at], paid[at - 1]]
  const last = addDays('2027-01-05', days - 1)
  const example = [
    `${staff ? 'A player reaches' : 'You reach'} ${tier.name} on Jan 5: ${tier.name} through ${shortDate(last)}.`,
    `${money(tier)} or more after that, by ${shortDate(last)}: ${tier.name} again, through ${shortDate(addDays(last, days))}.`,
    `Less than ${money(tier)}: ${below ? `${below.name}, or Bronze if it is under ${money(below)}` : 'Bronze'}, from ${shortDate(addDays(last, 1))}.`,
  ]
  return { rules, example }
}

// What only staff need: who may change it, and what a change does. who: 'grandmaster', 'master',
// 'supervisor', 'basic' or 'given' (a basic user the master lets change it).
export function staffTierRules(who, days = 30) {
  return [
    { icon: 'lock', title: 'Who can change this', text: {
      grandmaster: 'You are a grandmaster: you can change it in every game room. Choose the room at the top first; a change counts for that room only. Each room’s master can change their own.',
      master: 'You are this game room’s master: you can change the amounts, the days, the free tier and a player’s tier. Other supervisors only see it.',
      given: 'Your game room’s master lets you change the amounts, the days, the free tier and a player’s tier.',
    }[who] || 'You can see this page but not change it. Ask your game room’s master for a change.' },
    { icon: 'card', title: 'Which deposits count', text: 'Completed PayFe deposits to this game room, made since the player signed up. They count at the full amount sent, before PayFe’s fee. Pending, failed and refunded ones do not.' },
    ...(who === 'basic' ? [] : [
      { icon: 'edit', title: 'Changing the amounts', text: 'Everyone in the game room is counted again at once, so some players can move up or down straight away.' },
      { icon: 'clock', title: 'Changing the days', text: `Players finish the ${days} days they are in. The new number counts from their next ones.` },
      { icon: 'user', title: 'A tier set by hand', text: 'You can move a player up or down. It stays until you choose Revert to Normal. Moved up, they get everything of that tier, and their deposits can still take them higher. Moved down, they are held there, also during a free tier.' },
    ]),
    { icon: 'calendar', title: 'When a day ends', text: 'At midnight US Eastern time. A player whose tier changes then gets a notification.' },
  ]
}

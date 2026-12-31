// Promos: the words, sums and form checks for the player and supervisor pages.

export const PROMO_NAMES = { first_players: 'First Players Bonus', happy_hour: 'Happy Hour', login_bonus: 'Login Bonus' }
export const PROMO_PICTURES = { first_players: 'promos', happy_hour: 'happyHour', login_bonus: 'rewards' }
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
// Whether a promo skips the $25 of free rewards a Bronze player can get in 30 days.
export const TIER_LIMIT = [{ value: true, label: 'Full points for every tier' }, { value: false, label: 'Keep the Bronze limit' }]
export const limitHint = (noLimit) => (noLimit ? 'Bronze players get the full points too, on top of their $25 in 30 days.' : 'Bronze players get at most $25 of free rewards in 30 days, all rewards together.')
export const TIMES = [{ value: 1, label: 'Once' }, { value: 2, label: 'Twice' }, { value: 0, label: 'Every deposit' }]

const number = (value) => Number(value || 0).toLocaleString('en-US')
export const formatPoints = number
export const formatMoney = (value) => {
  const amount = Number(value || 0)
  return `$${amount.toLocaleString('en-US', Number.isInteger(amount) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
export const hourLabel = (hour) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`
// "1:00 PM"
export const clockLabel = (hour) => `${hour % 12 || 12}:00 ${hour % 24 < 12 ? 'AM' : 'PM'}`

const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

// "Every day", "Fri, Sat, Sun", "Jan 5 only", "Every day until Jan 5"
export function daysText({ days, lastDay }, today) {
  if (lastDay && lastDay === today) return 'Today only'
  // Weeks are read from Monday, so a weekend stays together.
  const names = days.length === 7 ? 'Every day' : [1, 2, 3, 4, 5, 6, 0].filter((day) => days.includes(day)).map((day) => DAY_NAMES[day]).join(', ')
  return lastDay ? `${names} until ${shortDay(lastDay)}` : names
}

const oftenText = (kind, times, noLimit) => [howOften(kind, times), noLimit && 'full points for every tier'].filter(Boolean).join(', ')
const howOften = (kind, times) => {
  const daily = kind === 'happy_hour' ? ' a day' : ''
  if (times === 0) return 'You get it on every deposit'
  return times === 2 ? `Up to 2 times${daily} for each player` : `Once${daily} for each player`
}

// The longest title staff can write, as on the server.
export const MAX_TITLE = 60

// What a player reads about a promo that is on. With the staff's own title the usual one moves
// into the text, because it is the only place that says how many points a player gets.
export function offerText(promo) {
  const offer = usualOffer(promo)
  const title = (promo.title || '').trim()
  return title ? { ...offer, title, text: `${offer.title}. ${offer.text}` } : offer
}

export function usualOffer(promo) {
  const { kind, points, minDeposit, players, times } = promo
  if (kind === 'login_bonus') {
    return { title: players === 1 ? `The first player to log in gets ${number(points)} points` : `First ${number(players)} players to log in get ${number(points)} points each`, text: 'Just for logging in. One time for each player.', often: promo.noLimit ? 'Full points for every tier' : '' }
  }
  const send = `Deposit ${formatMoney(minDeposit)} or more at once`
  if (kind === 'first_players') {
    return { title: players === 1 ? `The first player gets ${number(points)} points` : `First ${number(players)} players get ${number(points)} points each`, text: promo.placesLeft === 0 ? `${send}.` : `${send} to claim your spot.`, often: oftenText(kind, times, promo.noLimit) }
  }
  return {
    title: `Get ${number(points)} points this happy hour`,
    text: `${send}, ${hourLabel(promo.fromHour)} to ${hourLabel(promo.toHour)} US Eastern.`,
    often: oftenText(kind, times, promo.noLimit),
  }
}

// "2 days 3 h", "3 h 05 min", "4 min 09 s"
export function shortTime(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000))
  const [days, hours, minutes] = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60]
  const two = (value) => String(value).padStart(2, '0')
  if (days) return `${days} ${days === 1 ? 'day' : 'days'} ${hours} h`
  if (hours) return `${hours} h ${two(minutes)} min`
  return `${minutes} min ${two(seconds % 60)} s`
}

// The state of a promo for a player: { label, tone: 'on' | 'soon' | 'full', percent, over }.
// `over` means the hour that was shown has ended, so the page should load the next one.
export function promoState(promo, now = Date.now()) {
  const full = promo.placesLeft === 0
  if (promo.kind !== 'happy_hour') {
    const taken = promo.players - promo.placesLeft
    return {
      label: full ? `All ${number(promo.players)} spots are taken` : `${number(promo.placesLeft)} of ${number(promo.players)} spots left`,
      tone: full ? 'full' : 'on', percent: Math.min(100, Math.round((taken / promo.players) * 1000) / 10), over: false,
    }
  }
  // Only in the staff's sample box: hours that are not saved yet have no clock.
  if (!promo.startsAt) return { label: 'The countdown shows here', tone: 'soon', percent: null, over: false }
  const [starts, ends] = [Date.parse(promo.startsAt), Date.parse(promo.endsAt)]
  if (now >= ends) return { label: 'This happy hour is over', tone: 'full', percent: null, over: true }
  if (now < starts) return { label: `Starts in ${shortTime(starts - now)}`, tone: 'soon', percent: null, over: false }
  if (full) return { label: 'All spots for today are taken', tone: 'full', percent: null, over: false }
  const left = promo.placesLeft === null ? '' : ` · ${number(promo.placesLeft)} ${promo.placesLeft === 1 ? 'spot' : 'spots'} left`
  return { label: `On now, ends in ${shortTime(ends - now)}${left}`, tone: 'on', percent: null, over: false }
}

// What the player already has from a promo, or null.
export function mineText(promo) {
  const given = promo.mine.filter((item) => item.status === 'given').reduce((sum, item) => sum + item.points, 0)
  if (given) return { text: `You got ${number(given)} points${promo.kind === 'happy_hour' ? ' today' : ''}`, tone: 'ok' }
  if (promo.mine.some((item) => item.status === 'waiting')) return { text: 'You got a spot. Our team is approving your points.', tone: 'wait' }
  if (promo.held && promo.placesLeft > 0) return { text: { locked: 'Load $25 in total to get this bonus.', id: 'Verify your birthday to get this bonus.' }[promo.held] || "You've reached max rewards for this tier. Reach Silver to earn more.", tone: 'wait' }
  if (promo.mine.length) return { text: 'We are checking your deposit. This takes about 10 minutes.', tone: 'wait' }
  return null
}

// What a player reads for a day after a promo has ended: { title, text }.
export function endedText({ kind, players, mine, today }) {
  const sum = (status) => mine.filter((item) => item.status === status).reduce((total, item) => total + item.points, 0)
  const [given, waiting] = [sum('given'), sum('waiting')]
  const thanks = 'Thank you for playing with us.'
  if (kind !== 'happy_hour') {
    const winner = players === 1 ? 'You were the first player' : `You were one of the first ${number(players)} players`
    if (given) return { title: 'You made it! 🎉', text: `${winner} and got ${number(given)} points. ${thanks}` }
    if (waiting) return { title: 'You made it! 🎉', text: `${winner}. Our team is approving your ${number(waiting)} points.` }
    return { title: "That's a wrap!", text: `${players === 1 ? 'The only spot is taken' : `All ${number(players)} spots are taken`}. Thank you for playing. Watch this space for the next promo.` }
  }
  if (given) return { title: 'Happy hour has ended 🎉', text: `You got ${number(given)} points ${today ? 'today' : 'yesterday'}. ${thanks}` }
  if (waiting) return { title: 'Happy hour has ended 🎉', text: `Our team is approving your ${number(waiting)} points. ${thanks}` }
  if (mine.length) return { title: 'Happy hour has ended', text: `We are checking your deposit. This takes about 10 minutes.` }
  return { title: 'Happy hour has ended', text: 'Thank you for playing. Watch this space for the next one.' }
}

// ---------- Supervisor page ----------

// "Jan 4 at 1:00 PM (ET)"
export const nextText = (value) => {
  const part = (options) => new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', ...options })
  return `${part({ month: 'short', day: 'numeric' })} at ${part({ hour: 'numeric', minute: '2-digit' })} (ET)`
}

// A promo's state on its card: { label, tone, line }.
export function cardState(promo) {
  if (promo.endedUntil) return { label: 'Finished', tone: 'off', line: `Finished. Players see a thank-you message until ${nextText(promo.endedUntil)}` }
  if (!promo.enabled) return { label: 'Hidden', tone: 'off', line: 'OFF • Hidden from players' }
  if (promo.kind !== 'happy_hour') return { label: 'Live', tone: 'on', line: `ON • ${number(promo.taken)} of ${number(promo.rules.players)} spots taken` }
  if (promo.next?.live) return { label: 'Live', tone: 'on', line: `ON NOW • ${number(promo.taken)} ${promo.taken === 1 ? 'player' : 'players'} so far` }
  return promo.next ? { label: 'On', tone: 'on', line: `ON • Next: ${nextText(promo.next.startsAt)}` } : { label: 'Over', tone: 'wait', line: 'ON, but its last day is over' }
}

// The number on "View Entries": with a limit "44/50" (of today for a happy hour), else "44".
export function entriesText(promo, latestRun) {
  if (promo.enabled && promo.rules.players) return `${number(promo.taken)}/${number(promo.rules.players)}`
  return number(latestRun?.players)
}

// ---------- Supervisor form ----------

export const toDraft = ({ enabled, rules }) => ({
  enabled, ...rules, minDeposit: String(rules.minDeposit), points: String(rules.points),
  players: rules.players ? String(rules.players) : '', lastDay: rules.lastDay || '', title: rules.title || '',
})

export function fromDraft(kind, draft) {
  const body = { enabled: draft.enabled, players: Number(draft.players || 0), minDeposit: Number(draft.minDeposit), points: Number(draft.points), times: draft.times, approval: draft.approval, noLimit: draft.noLimit, title: draft.title.trim() }
  return kind === 'happy_hour' ? { ...body, fromHour: draft.fromHour, toHour: draft.toHour, days: draft.days, lastDay: draft.lastDay || null } : body
}

// The box as players will see it, with the rules in the form. A number that is still empty shows
// as it was saved. The clock shows only while the saved hours and days are the ones in the form.
export function previewOf(promo, typed = promo.rules) {
  const saved = promo.rules
  const rules = {
    ...typed, minDeposit: typed.minDeposit || saved.minDeposit, points: typed.points || saved.points,
    players: promo.kind !== 'happy_hour' ? typed.players || saved.players : typed.players,
  }
  const times = ({ fromHour, toHour, days, lastDay }) => JSON.stringify([fromHour, toHour, days, lastDay || null])
  const clock = promo.next && times(rules) === times(saved) ? { startsAt: promo.next.startsAt, endsAt: promo.next.endsAt } : {}
  return { kind: promo.kind, ...rules, ...clock, picture: promo.picture, placesLeft: rules.players ? Math.max(0, rules.players - (promo.taken || 0)) : null, mine: [] }
}

// Points and dollars are the same prize: staff may type either one.
export const pointsToDollars = (points, pointsPerDollar) => Math.round((Number(points || 0) / pointsPerDollar) * 100) / 100
export const dollarsToPoints = (dollars, pointsPerDollar) => String(Math.min(9999999, Math.round(Number(dollars || 0) * pointsPerDollar)) || '')

export function draftProblem(kind, draft, today) {
  if (kind !== 'happy_hour' && !(Number(draft.players) >= 1 && Number(draft.players) <= 100000)) return 'Fill in how many players can get it.'
  if (kind !== 'login_bonus' && !(Number(draft.minDeposit) >= 1 && Number(draft.minDeposit) <= 100000)) return 'The minimum deposit must be from $1 to $100,000.'
  if (!(Number(draft.points) >= 1 && Number(draft.points) <= 1000000)) return 'The points must be from 1 to 1,000,000.'
  if (kind === 'happy_hour') {
    if (draft.toHour <= draft.fromHour) return 'The end must be after the start.'
    if (!draft.days.length) return 'Choose at least one day.'
    if (draft.enabled && draft.lastDay && draft.lastDay < today) return 'The last day is already over. Choose a later day, or clear it.'
  }
  return ''
}

// What it can cost, in one line.
export function costText(kind, draft, pointsPerDollar) {
  const rules = fromDraft(kind, draft)
  const dollars = (points) => formatMoney(Math.round((points / pointsPerDollar) * 100) / 100)
  const each = rules.points * (rules.times || 1)
  const daily = kind === 'happy_hour' ? ' a day' : ''
  if (rules.times === 0) return `No fixed top cost: each deposit costs ${dollars(rules.points)} (${number(rules.points)} points).`
  if (!rules.players) return `No fixed top cost: each player can cost ${dollars(each)}${daily} (${number(each)} points).`
  return `Most it can cost${daily}: ${number(rules.players)} × ${number(each)} points = ${dollars(rules.players * each)}.`
}

// ---------- Winners ----------

const REASONS = {
  too_early: 'Before the promo started', full: 'All spots were taken', refunded: 'Refunded', not_completed: 'Payment not completed',
  removed: 'Removed by staff', other_promo: 'Got the other promo, which gives more', outside_hours: 'Outside the happy hour',
  locked: 'Has not loaded $25 yet', id: 'Birthday not verified yet', limit: 'Bronze, already got $25 in their 30 days',
  new: 'Just arrived, being checked', too_late: 'Arrived too late from PayFe',
}
export const reasonText = ({ reason, minDeposit }) => (reason === 'too_small' ? `Under ${formatMoney(minDeposit)}` : REASONS[reason] || 'Did not fit the promo')

// One line per player, in the order of their places, with every deposit that won.
export function groupWinners(winners) {
  const players = new Map()
  for (const award of winners) {
    if (!players.has(award.phone)) players.set(award.phone, { phone: award.phone, name: award.name, place: award.place, awards: [], points: 0 })
    const player = players.get(award.phone)
    player.awards.push(award)
    if (award.status === 'given') player.points += award.points
  }
  return [...players.values()].map((player) => ({
    ...player,
    status: ['checking', 'waiting'].find((status) => player.awards.some((award) => award.status === status)) || 'given',
  }))
}

export function matchesSearch(row, search) {
  const text = search.trim().toLowerCase()
  const digits = text.replace(/\D/g, '')
  return !text || row.name.toLowerCase().includes(text) || (digits.length >= 3 && row.phone.includes(digits))
}

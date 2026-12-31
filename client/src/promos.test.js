import test from 'node:test'
import assert from 'node:assert/strict'
import { cardState, clockLabel, entriesText, costText, daysText, dollarsToPoints, draftProblem, endedText, fromDraft, groupWinners, matchesSearch, mineText, offerText, pointsToDollars, previewOf, promoState, reasonText, shortTime, toDraft } from './promos.js'

const first = { kind: 'first_players', players: 300, minDeposit: 100, points: 1000, times: 1, placesLeft: 213, mine: [] }
const happy = { kind: 'happy_hour', players: 0, minDeposit: 50, points: 3000, times: 1, fromHour: 20, toHour: 21, days: [0, 1, 2, 3, 4, 5, 6], lastDay: null, placesLeft: null, startsAt: '2027-01-05T20:00:00-05:00', endsAt: '2027-01-05T21:00:00-05:00', mine: [] }
const at = (time) => Date.parse(`2027-01-05T${time}-05:00`)

test('what players read', () => {
  assert.equal(offerText(first).title, 'First 300 players get 1,000 points each')
  assert.equal(offerText(first).text, 'Deposit $100 or more at once to claim your spot.')
  assert.equal(offerText({ ...first, placesLeft: 0 }).text, 'Deposit $100 or more at once.')
  assert.equal(offerText({ ...first, players: 1 }).title, 'The first player gets 1,000 points')
  assert.equal(offerText(happy).title, 'Get 3,000 points this happy hour')
  assert.equal(offerText(first).often, 'Once for each player')
  assert.equal(offerText(happy).text, 'Deposit $50 or more at once, 8 PM to 9 PM US Eastern.')
  assert.equal(offerText({ ...happy, times: 2, fromHour: 0, toHour: 24 }).text, 'Deposit $50 or more at once, 12 AM to 12 AM US Eastern.')
  assert.equal(offerText({ ...happy, times: 2 }).often, 'Up to 2 times a day for each player')
  assert.equal(offerText({ ...first, times: 0 }).often, 'You get it on every deposit')
  assert.equal(offerText({ ...happy, noLimit: true }).often, 'Once a day for each player, full points for every tier')
})

test("the staff's own title keeps the points and the rules below it", () => {
  assert.deepEqual(offerText({ ...happy, title: 'Late Night Madness' }), {
    title: 'Late Night Madness', often: 'Once a day for each player',
    text: 'Get 3,000 points this happy hour. Deposit $50 or more at once, 8 PM to 9 PM US Eastern.',
  })
  assert.equal(offerText({ ...first, title: '' }).title, 'First 300 players get 1,000 points each')
  assert.equal(offerText({ ...first, title: '   ' }).title, 'First 300 players get 1,000 points each')
})

test('the sample box follows the form, and shows a clock only for saved hours', () => {
  const { fromHour, toHour, days, lastDay, startsAt, endsAt } = happy
  const rules = { players: 0, minDeposit: 50, points: 1500, times: 1, title: '', fromHour, toHour, days, lastDay }
  const promo = { kind: 'happy_hour', rules, next: { live: false, startsAt, endsAt }, picture: null }
  assert.equal(promoState(previewOf(promo), at('19:00:00')).label, 'Starts in 1 h 00 min')
  const typed = previewOf(promo, { ...rules, points: 1000, fromHour: 13, toHour: 14 })
  assert.equal(offerText(typed).title, 'Get 1,000 points this happy hour')
  assert.match(offerText(typed).text, /1 PM to 2 PM/)
  assert.equal(promoState(typed, at('19:00:00')).label, 'The countdown shows here')
  assert.equal(promoState(previewOf(promo, { ...rules, points: 1000 }), at('19:00:00')).label, 'Starts in 1 h 00 min')
  assert.equal(offerText(previewOf(promo, { ...rules, points: 0 })).title, 'Get 1,500 points this happy hour')
  const spots = { kind: 'first_players', rules: { players: 300, minDeposit: 100, points: 1000 }, taken: 87 }
  assert.equal(previewOf(spots).placesLeft, 213)
  assert.equal(previewOf(spots, { ...spots.rules, players: 0 }).placesLeft, 213)
})

test('spots left and the happy hour clock', () => {
  assert.deepEqual(promoState(first), { label: '213 of 300 spots left', tone: 'on', percent: 29, over: false })
  assert.equal(promoState({ ...first, placesLeft: 0 }).label, 'All 300 spots are taken')
  assert.equal(promoState(happy, at('17:55:00')).label, 'Starts in 2 h 05 min')
  assert.equal(promoState(happy, at('20:55:51')).label, 'On now, ends in 4 min 09 s')
  assert.equal(promoState({ ...happy, placesLeft: 1 }, at('20:00:00')).label, 'On now, ends in 1 h 00 min · 1 spot left')
  assert.equal(promoState({ ...happy, placesLeft: 0 }, at('20:10:00')).tone, 'full')
  assert.equal(promoState(happy, at('21:00:00')).over, true)
  assert.equal(shortTime(90000 * 1000), '1 day 1 h')
})

test('what the player already has', () => {
  assert.equal(mineText(first), null)
  assert.match(mineText({ ...first, mine: [{ status: 'checking', points: 1000 }] }).text, /10 minutes/)
  assert.equal(mineText({ ...happy, mine: [{ status: 'given', points: 3000 }, { status: 'checking', points: 3000 }] }).text, 'You got 3,000 points today')
})

test('the message after a promo has ended', () => {
  const ended = (kind, mine = [], more = {}) => Object.values(endedText({ kind, ended: true, players: 300, today: true, mine, ...more })).join(' | ')
  const won = (status, points = 1000) => ({ status, points })
  assert.equal(ended('first_players', [won('given')]), 'You made it! 🎉 | You were one of the first 300 players and got 1,000 points. Thank you for playing with us.')
  assert.equal(ended('first_players', [won('waiting')]), 'You made it! 🎉 | You were one of the first 300 players. Our team is approving your 1,000 points.')
  assert.equal(ended('first_players'), "That's a wrap! | All 300 spots are taken. Thank you for playing. Watch this space for the next promo.")
  assert.match(ended('first_players', [], { players: 1 }), /The only spot is taken/)
  assert.equal(ended('happy_hour', [won('given', 3000)]), 'Happy hour has ended 🎉 | You got 3,000 points today. Thank you for playing with us.')
  assert.match(ended('happy_hour', [won('given', 3000)], { today: false }), /3,000 points yesterday/)
  assert.match(ended('happy_hour', [won('checking', 3000)]), /We are checking your deposit/)
  assert.equal(ended('happy_hour'), 'Happy hour has ended | Thank you for playing. Watch this space for the next one.')
})

test('days', () => {
  assert.equal(daysText({ days: [0, 1, 2, 3, 4, 5, 6] }), 'Every day')
  assert.equal(daysText({ days: [0, 5, 6], lastDay: '2027-01-31' }, '2027-01-05'), 'Fri, Sat, Sun until Jan 31')
  assert.equal(daysText({ days: [2], lastDay: '2027-01-05' }, '2027-01-05'), 'Today only')
})

test('the settings form', () => {
  const draft = toDraft({ enabled: true, rules: { players: 300, minDeposit: 100, points: 1000, times: 1, approval: false, noLimit: true } })
  assert.deepEqual(fromDraft('first_players', draft), { enabled: true, players: 300, minDeposit: 100, points: 1000, times: 1, approval: false, noLimit: true, title: '' })
  assert.equal(fromDraft('first_players', { ...draft, title: ' New Year party ' }).title, 'New Year party')
  assert.equal(draftProblem('first_players', draft), '')
  assert.ok(draftProblem('first_players', { ...draft, players: '' }))
  const hours = toDraft({ enabled: true, rules: { players: 0, minDeposit: 50, points: 3000, times: 1, approval: false, fromHour: 20, toHour: 21, days: [1], lastDay: null } })
  assert.equal(draftProblem('happy_hour', hours, '2027-01-05'), '')
  assert.equal(fromDraft('happy_hour', hours).lastDay, null)
  assert.ok(draftProblem('happy_hour', { ...hours, toHour: 20 }, '2027-01-05'))
  assert.ok(draftProblem('happy_hour', { ...hours, lastDay: '2027-01-04' }, '2027-01-05'))
  assert.equal(costText('first_players', draft, 100), 'Most it can cost: 300 × 1,000 points = $3,000.')
  assert.equal(costText('first_players', { ...draft, times: 2 }, 100), 'Most it can cost: 300 × 2,000 points = $6,000.')
  assert.equal(costText('first_players', { ...draft, times: 0 }, 100), 'No fixed top cost: each deposit costs $10 (1,000 points).')
  assert.equal(costText('happy_hour', hours, 100), 'No fixed top cost: each player can cost $30 a day (3,000 points).')
  assert.equal(costText('happy_hour', { ...hours, players: '200' }, 100), 'Most it can cost a day: 200 × 3,000 points = $6,000.')
})

test('winners', () => {
  const rows = groupWinners([
    { phone: '12125550101', name: 'Ana A', place: 1, status: 'given', points: 1000 }, { phone: '12125550102', name: 'Ben B', place: 2, status: 'waiting', points: 1000 },
    { phone: '12125550101', name: 'Ana A', place: 1, status: 'given', points: 1000 },
  ])
  assert.deepEqual(rows.map((row) => [row.name, row.awards.length, row.points, row.status]), [['Ana A', 2, 2000, 'given'], ['Ben B', 1, 0, 'waiting']])
  assert.ok(matchesSearch(rows[0], ' ana') && matchesSearch(rows[0], '(212) 555-0101') && !matchesSearch(rows[0], 'ben'))
  assert.equal(reasonText({ reason: 'too_small', minDeposit: 100 }), 'Under $100')
  assert.equal(reasonText({ reason: 'full' }), 'All spots were taken')
})

test("a promo's card for staff: its state and its number of entries", () => {
  const rules = { players: 50, fromHour: 13, toHour: 14 }
  assert.deepEqual(cardState({ kind: 'happy_hour', enabled: false, rules }).label, 'Hidden')
  assert.deepEqual(cardState({ kind: 'happy_hour', enabled: true, rules, taken: 0, next: { startsAt: '2027-01-04T13:00:00-05:00' } }), { label: 'On', tone: 'on', line: 'ON • Next: Jan 4 at 1:00 PM (ET)' })
  assert.equal(cardState({ kind: 'happy_hour', enabled: true, rules, taken: 1, next: { live: true } }).line, 'ON NOW • 1 player so far')
  assert.equal(cardState({ kind: 'happy_hour', enabled: true, rules, taken: 0 }).tone, 'wait')
  assert.equal(cardState({ kind: 'first_players', enabled: true, rules, taken: 44 }).line, 'ON • 44 of 50 spots taken')
  assert.equal(entriesText({ enabled: true, rules, taken: 44 }), '44/50')
  assert.equal(entriesText({ enabled: false, rules }, { players: 1200 }), '1,200')
  assert.equal(entriesText({ enabled: true, rules: { players: 0 } }), '0')
  assert.equal(clockLabel(13), '1:00 PM')
})

test('the login bonus: words, amounts, checks and cost', () => {
  const promo = { kind: 'login_bonus', enabled: true, taken: 10, players: 50, points: 500, minDeposit: 0, times: 1, placesLeft: 40, title: '', mine: [] }
  assert.deepEqual(offerText(promo), { title: 'First 50 players to log in get 500 points each', text: 'Just for logging in. One time for each player.', often: '' })
  assert.equal(offerText({ ...promo, title: 'Welcome back' }).text, 'First 50 players to log in get 500 points each. Just for logging in. One time for each player.')
  assert.equal(promoState(promo).label, '40 of 50 spots left')
  assert.equal(mineText(promo), null)
  assert.equal(mineText({ ...promo, held: 'locked' }).text, 'Load $25 in total to get this bonus.')
  assert.equal(mineText({ ...promo, held: 'locked', placesLeft: 0 }), null)
  assert.equal(mineText({ ...promo, mine: [{ status: 'given', points: 500 }] }).text, 'You got 500 points')
  assert.match(endedText({ kind: 'login_bonus', players: 50, mine: [] }).text, /All 50 spots/)

  assert.equal(pointsToDollars('500', 100), 5)
  assert.equal(dollarsToPoints('7.5', 100), '750')
  assert.equal(dollarsToPoints('', 100), '')

  const draft = toDraft({ enabled: true, rules: { players: 50, minDeposit: 0, points: 500, times: 1, approval: false, title: '' } })
  assert.equal(draftProblem('login_bonus', draft, '2027-01-05'), '')
  assert.notEqual(draftProblem('login_bonus', { ...draft, players: '' }, '2027-01-05'), '')
  assert.notEqual(draftProblem('login_bonus', { ...draft, points: '' }, '2027-01-05'), '')
  assert.match(costText('login_bonus', draft, 100), /50 × 500 points = \$250/)
})

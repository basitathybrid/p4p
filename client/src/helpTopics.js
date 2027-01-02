import { DAY_NAMES } from './claimDay.js'

// The "How it works" menu behind the ? in the players' header. To change a text, change it here.
//   picture   from PageTitle.jsx (PICTURES), also used in `flow`: three pictures with arrows between
//   feature   the game room feature it belongs to; it is left out while that feature is off
//   link      the page its button opens
// `facts` are this game room's own settings: { claimDay, smallest, pointsPerDollar, steps, days }.
// What is not known yet is left out, so the text is never wrong.

const money = (value) => `$${Number(value).toLocaleString('en-US')}`

function rateRange(steps) {
  const rates = (steps || []).map((step) => Number(step.rate))
  if (!rates.length) return ''
  const [low, high] = [Math.min(...rates), Math.max(...rates)]
  return low === high ? `${low}%` : `${low}% to ${high}%`
}

export function helpTopics(facts = {}, isOn = () => true) {
  const { claimDay, smallest, pointsPerDollar, steps, days } = facts
  const range = rateRange(steps)
  const known = (...lines) => lines.filter(Boolean)
  return [
    {
      id: 'join', picture: 'approvals', title: 'Join a Gameroom', short: 'Get the Gameroom ID from your gameroom owner.',
      flow: ['ids', 'waiting', 'approved'],
      steps: ['Ask your gameroom owner for the Gameroom ID. It has 7 digits.', 'Tap Add Gameroom, type the ID and tap the name that shows up.', 'Check your details and send them. The team there approves you.'],
      link: { to: '/customer/join-room', label: 'Add Gameroom' },
    },
    {
      id: 'account', feature: 'game_accounts', picture: 'ids', title: 'Need a Game Account?', short: 'Request a Mobile ID for your favorite game.',
      flow: ['games', 'waiting', 'ids'],
      steps: ['Choose the game you want to play and send the request.', 'The team makes your account.', 'Your Mobile ID and password show under My Profile & Logins.'],
      link: { to: '/customer/request-account', label: 'Request an account' },
    },
    {
      id: 'switch', picture: 'games', title: 'Switch Gamerooms', short: 'Manage and move between your approved gamerooms.',
      flow: ['home', 'games', 'approved'],
      steps: ['Tap the lion, or the gameroom name at the top.', 'Tap the gameroom you want to open.', 'Points, tier and missions are separate in every gameroom. If you delete a gameroom, its points are lost.'],
      link: { to: '/customer/choose-room', label: 'My gamerooms' },
    },
    {
      id: 'deposits', picture: 'transactions', title: 'Deposits', short: 'Add funds and track your deposits.',
      flow: ['deposits', 'transactions', 'tiers'],
      steps: ['Send your deposit with PayFe, the way your gameroom told you.', 'Use the same phone number as here, so we know it is yours. New number on PayFe? Change it here too: View My Profile, then Change.', 'It shows under Transactions, usually within 15 minutes, and counts toward your tier.'],
      link: { to: '/customer/transactions', label: 'My transactions' },
    },
    {
      id: 'cashback', feature: 'cashback', picture: 'cashback', title: 'Cashback', short: range ? `Earn ${range} back on every deposit.` : 'Earn part of every deposit back.',
      flow: ['deposits', 'cashback', 'points'],
      steps: known('Every deposit earns cashback by itself. You do not have to ask for it.', steps?.length && `Your tier sets the rate: ${steps.map((step) => `${step.tier} ${Number(step.rate)}%`).join(', ')}.`, `It goes straight into your points${pointsPerDollar ? `. ${Number(pointsPerDollar).toLocaleString('en-US')} points are worth $1` : ''}.`),
      link: { to: '/customer/cashback', label: 'My cashback' },
    },
    {
      id: 'points', feature: 'daily_missions', picture: 'points', title: 'Earn Points', short: 'Build points with missions, cashback and referrals.',
      flow: ['missions', isOn('referrals') ? 'refer' : 'cashback', 'points'],
      steps: known('Finish Daily Missions. New ones start every day at 5 AM Eastern time.', isOn('referrals') && 'Invite friends with Refer a Friend.', 'Look out for promos and cashback: those points come by themselves.'),
      link: { to: '/customer/missions', label: 'Daily Missions' },
    },
    {
      id: 'claim', feature: 'game_credit', picture: 'claim', title: 'Claim Rewards', short: 'Redeem your points for game credit.',
      flow: ['points', 'claim', 'games'],
      steps: known(
        claimDay === null ? 'You can claim any day.' : claimDay !== undefined && `Claims are open from ${DAY_NAMES[claimDay]} 5 AM to ${DAY_NAMES[(claimDay + 1) % 7]} 5 AM Eastern time.`,
        `Choose the amount, your game and your Mobile ID.${smallest ? ` The smallest claim is ${money(smallest)}.` : ''}`,
        'The team adds the credit in your game. If they cannot, your points come back.',
      ),
      link: { to: '/customer/game-credit', label: 'Claim Rewards' },
    },
    {
      id: 'spin', feature: 'daily_spin', picture: 'spin', title: 'Daily Spin', short: 'Spin once a day for free points.',
      flow: ['spin', 'points', 'claim'],
      steps: ['The wheel opens when you sign in. You have one free spin a day.', 'Whatever you win goes straight into your points.', 'Come back tomorrow for a new spin.'],
    },
    {
      id: 'tiers', picture: 'tiers', title: 'Membership Tiers', short: `Check your tier, benefits and ${days ? `${days}-day ` : ''}progress.`,
      flow: ['tier-bronze', 'tier-gold', 'tier-diamond'],
      steps: known(
        steps?.length && `Your deposits set your tier: ${steps.filter((step) => Number(step.minimum) > 0).map((step) => `${step.tier} from ${money(step.minimum)}`).join(', ')}.`,
        'A higher tier means better perks.',
        days && `You keep a tier for ${days} days from the day you reach it. What you deposit after that decides the next ${days}.`,
      ),
      link: { to: '/customer/tiers', label: 'My tier' },
    },
  ].filter((topic) => !topic.feature || isOn(topic.feature))
}

// Refer a Friend: codes, share links and the words for each stage of a referral.

const CODE_LENGTH = 7
const STORE_KEY = 'p4p_referral_code'

export function cleanReferralCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH)
}

export function isFullReferralCode(value) {
  return cleanReferralCode(value).length === CODE_LENGTH
}

// The code from ?ref= in this page's address. It is kept for this tab only, so looking around
// before signing up does not lose it, and the next person on this device does not get it.
export function linkedReferralCode(search, storage) {
  const fromAddress = cleanReferralCode(new URLSearchParams(search).get('ref'))
  try {
    if (isFullReferralCode(fromAddress)) {
      storage?.setItem(STORE_KEY, fromAddress)
      return fromAddress
    }
    return cleanReferralCode(storage?.getItem(STORE_KEY))
  } catch {
    return fromAddress
  }
}

export function forgetReferralCode(storage) {
  try {
    storage?.removeItem(STORE_KEY)
  } catch {
    // Private mode: nothing was kept.
  }
}

export function referralLink(origin, roomCode, code) {
  return `${origin}/signup?room=${encodeURIComponent(roomCode)}&ref=${encodeURIComponent(code)}`
}

export function shareText(link, friendReward) {
  return friendReward > 0
    ? `Join me on Play4Perks. You can get $${friendReward} in game credit when you play: ${link}`
    : `Join me on Play4Perks: ${link}`
}

// The reward steps in plain words, from the room's settings.
export function rewardSummary({ requireId, minDeposit, inviterReward, friendReward }) {
  const when = `when your friend ${requireId ? 'verifies their ID and ' : ''}deposits $${minDeposit}`
  if (inviterReward && friendReward) {
    return inviterReward === friendReward ? `You both get $${inviterReward} ${when}` : `You get $${inviterReward} and your friend gets $${friendReward} ${when}`
  }
  return inviterReward ? `You get $${inviterReward} ${when}` : `Your friend gets $${friendReward} ${when}`
}

export function stageText(referral, rules, { staff = false } = {}) {
  switch (referral.stage) {
    case 'rewarded':
      return { label: staff ? 'Rewarded' : referral.dollars ? `You earned $${referral.dollars}` : 'Rewarded', tone: 'completed' }
    case 'signed_up':
      return { label: 'Waiting for approval', tone: 'pending' }
    case 'needs_id':
      return { label: 'Needs to verify their ID', tone: 'pending' }
    case 'approved':
      return { label: `Needs $${rules.minDeposit} in deposits`, tone: 'pending' }
    case 'not_regular':
      return { label: staff ? 'Inviter is not a regular player yet' : 'Waiting for your own deposits', tone: 'pending' }
    case 'review':
      return { label: staff ? 'Needs your approval' : 'Reward being reviewed', tone: 'pending' }
    case 'next_month':
      return { label: staff ? 'Monthly limit reached, approve next month' : 'Monthly limit reached, reviewed next month', tone: 'pending' }
    case 'not_approved':
      return { label: 'Not approved', tone: 'cancelled' }
    default:
      return { label: staff ? 'Blocked' : 'Not counted', tone: 'rejected' }
  }
}

// The player's own part of the deal: being a regular player.
export function regularText(deposits, regularDeposits) {
  if (!regularDeposits) return null
  const need = `${regularDeposits} deposit${regularDeposits === 1 ? '' : 's'} in the last 30 days`
  return deposits >= regularDeposits
    ? { ok: true, text: 'You are a regular player, so your invites can be rewarded.' }
    : { ok: false, text: `Rewards are for regular players: you need ${need}. You have ${deposits}.` }
}

export function smallPrint({ monthlyLimit }) {
  return `Our team checks and approves each reward. You can be rewarded for up to ${monthlyLimit} friend${monthlyLimit === 1 ? '' : 's'} a month; any more are reviewed the next month. Your friend must be new to Play4Perks. Rewards are taken back if the deposit is refunded.`
}

// What is wrong with the supervisor's settings form (all values are typed text), or ''.
export function settingsProblem(draft) {
  const checks = [
    ['minDeposit', 1, 10000, 'Minimum deposit'], ['inviterReward', 0, 1000, 'Player reward'], ['friendReward', 0, 1000, 'Friend reward'],
    ['monthlyLimit', 1, 1000, 'Monthly limit'], ['regularDeposits', 0, 100, 'Regular player deposits'],
  ]
  for (const [key, min, max, label] of checks) {
    const value = Number(draft[key])
    if (!/^\d+$/.test(draft[key]) || value < min || value > max) return `${label} must be a whole number from ${min} to ${max.toLocaleString('en-US')}.`
  }
  return Number(draft.inviterReward) || Number(draft.friendReward) ? '' : 'Give a reward to the player, the friend, or both.'
}

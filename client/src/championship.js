// The Referral Championship (Damian, 2026-12-29): its countdown, its words and its official rules.

const DAY = 86400000
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const day = (value) => new Date(`${value}T12:00:00Z`)

export const longDay = (value) => day(value).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
export const shortDay = (value) => day(value).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
export const contestDays = ({ start, end }) => Math.round((day(end) - day(start)) / DAY) + 1
export const numberWord = (value) => WORDS[value] || String(value)
const separateDays = (count) => `${count} separate day${count === 1 ? '' : 's'}`

// What the clock shows: { label, parts: [[23, 'Days'], [14, 'Hrs']] }, or null when it is over.
// On its last day it counts hours and minutes.
export function countdown({ startsAt, endsAt }, now = Date.now()) {
  const soon = now < Date.parse(startsAt)
  const left = Date.parse(soon ? startsAt : endsAt) - now
  if (!(left > 0)) return null
  const minutes = Math.ceil(left / 60000)
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24]
  return { label: soon ? 'Starts In' : 'Ends In', parts: days ? [[days, days === 1 ? 'Day' : 'Days'], [hours, hours === 1 ? 'Hr' : 'Hrs']] : [[hours, hours === 1 ? 'Hr' : 'Hrs'], [minutes % 60, 'Min']] }
}

export const qualifiedPoints = ({ loginDays }) => ['Brand-new member', 'Verified account', `Active on ${separateDays(loginDays)}`, 'Good standing', 'No duplicate or self-referrals']

export const neededText = (qualified, { minReferrals }) => (qualified < minReferrals ? `${qualified} of ${minReferrals} needed to win` : `You have the ${minReferrals} needed to win`)

// One line for the home and Promos pages.
export function contestLine({ state, startsAt, endsAt, winner }, now = Date.now()) {
  if (winner) return `The winner is ${winner.name}`
  const clock = state === 'over' ? null : countdown({ startsAt, endsAt }, now)
  return clock ? `${clock.label} ${clock.parts.map(([value, unit]) => `${value} ${unit}`).join(' ')}` : 'Ended. The results are being checked.'
}

// Where one referral stands, for the staff.
export function referralLabel({ stage, days }, { loginDays }) {
  return {
    qualified: { label: 'Qualified', tone: 'completed' },
    active: { label: `${days} of ${loginDays} days`, tone: 'pending' },
    waiting: { label: 'Waiting for approval', tone: 'pending' },
    not_approved: { label: 'Not approved', tone: 'cancelled' },
    not_new: { label: 'Not a new member', tone: 'cancelled' },
    blocked: { label: 'Blocked', tone: 'rejected' },
    removed: { label: 'Taken out', tone: 'rejected' },
  }[stage] || { label: 'Not counted', tone: 'cancelled' }
}

// What is wrong with the staff's form, or ''. `draft` holds typed text.
export function contestProblem(draft, today) {
  if (!draft.start || !draft.end) return 'Choose the first and the last day.'
  const length = contestDays(draft)
  if (length < 1) return 'The last day must be after the first day.'
  if (length > 92) return 'The contest can run for 92 days at most.'
  const [days, least] = [Number(draft.loginDays), Number(draft.minReferrals)]
  if (!(days >= 1 && days <= 60)) return 'The days a friend must sign in must be from 1 to 60.'
  if (days > length) return 'The contest is shorter than the days a friend must sign in.'
  if (!(least >= 1 && least <= 1000)) return 'The least referrals to win must be from 1 to 1,000.'
  return today && draft.end < today ? 'The last day is already over.' : ''
}

// The official rules as Damian sent them. The days and numbers follow the contest's settings, so
// the text and the counting never disagree.
export function officialRules(rules) {
  const { start, end, loginDays, minReferrals } = rules
  return {
    title: `Freeplay Kingz ${contestDays(rules)} Day Referral Championship`,
    lead: 'NO PURCHASE OR DEPOSIT NECESSARY TO ENTER OR WIN.',
    sections: [
      { title: 'Sponsor', text: ['This promotion is sponsored by OPOS Solutions LLC, 8 The Green STE D, Dover, Delaware, 19901'] },
      { title: 'Contest Period', text: [`${longDay(start)}, at 12:00 AM through ${longDay(end)}, at 11:59 PM Eastern Time.`] },
      { title: 'Eligibility', text: ['Participants must:', ['Be at least 18 years old and meet the legal age of majority in their state.', 'Reside in an eligible U.S. state.', 'Be a verified Freeplay Kingz member on Play4Perks.', 'Maintain an account in good standing.'], 'Employees, staff, gameroom owners and their immediate family members are not eligible.'] },
      { title: 'Qualified Referrals', text: ['A referral qualifies when the referred individual:', ['Is a brand-new, eligible Play4Perks member.', "Registers using the participant's unique referral link or code.", 'Successfully verifies their account.', `Logs into Play4Perks on at least ${numberWord(loginDays)} separate day${loginDays === 1 ? '' : 's'} during the contest period.`, 'Maintains an account in good standing.'], 'Each eligible individual may count as one qualified referral.'] },
      { title: 'Minimum Requirement', text: [`Participants must obtain at least ${minReferrals} qualified referrals to be eligible to win. If no participant reaches ${minReferrals} qualified referrals, no prize will be awarded, subject to applicable law.`] },
      { title: 'Winner Selection', text: ['The eligible participant with the highest number of qualified referrals at the end of the contest wins. In the event of a tie, the participant who first reached the winning number of qualified referrals wins. Winner selection is based on verified referral performance, not a random drawing.'] },
      { title: 'Grand Prize', text: ['One Samsung 55-inch Smart TV. Retail Value: $599.00. The prize will be ordered through Amazon and delivered to the verified winner at no cost, within 10 days of the official winner announcement. The winner is responsible for any applicable taxes.'] },
      { title: 'Fraud and Abuse', text: ['The following activities are prohibited:', ['Fake or duplicate accounts.', 'Self-referrals.', 'Automated registrations.', 'Account manipulation.', 'Misleading advertising or unsolicited spam.', 'Any fraudulent activity intended to manipulate the leaderboard.'], 'Violations may result in referral removal or disqualification.'] },
      { title: 'Leaderboard and Verification', text: ['Leaderboard rankings are provisional until all referrals have been reviewed and verified by OPOS Solutions LLC.'] },
      { title: 'Independent Promotion', text: ['This contest is separate from all paid referral bonuses, cashback programs and other Play4Perks promotions. Purchases, deposits, gameplay and spending do not affect eligibility, qualification or leaderboard rankings.'] },
      { title: 'General Conditions', text: ['Participation constitutes acceptance of these official rules. The promotion is subject to applicable federal, state and local laws. Amazon and Samsung are not sponsors or administrators of this promotion.', 'VOID WHERE PROHIBITED BY LAW.', 'WWW.PLAY4PERKS.COM'] },
    ],
  }
}

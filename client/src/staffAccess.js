import { createContext, useContext } from 'react'

// What a basic user may open, chosen by the game room's master on the Staff page. The server refuses
// the rest (server/staffAccess.js, the same names); here its pages and menu items are left out.
// `work`: a supervisor's or master's own page, handed over whole (the owner, 2026-12-30: "give master acct to give
// any permission to basic user its on them"). Never by itself: only when ticked.
export const STAFF_AREAS = [
  { id: 'players', group: 'Everyday', label: 'Player Details', note: 'See players, deposits and history', paths: ['/basic-user/customers'] },
  { id: 'edit_players', group: 'Everyday', label: 'Change player details', note: 'Name, email and IDs, or reject', needs: 'players', paths: [] },
  { id: 'approve_players', group: 'Players', label: 'Approve new players', note: 'See who is waiting, approve or reject', paths: ['/basic-user/approvals'] },
  { id: 'tiers', group: 'Everyday', label: 'Rewards & Tiers', note: 'View only', paths: ['/basic-user/tiers'] },
  { id: 'game_credit', group: 'Everyday', label: 'Game Credit Configuration', note: 'View only', paths: ['/basic-user/game-credit-configuration'] },
  { id: 'missions', group: 'Everyday', label: 'Daily Missions', note: 'View only', paths: ['/basic-user/missions'] },
  { id: 'birthday', group: 'Everyday', label: 'Birthday Freeplay', note: 'View only', paths: ['/basic-user/birthday-freeplay'] },
  { id: 'ids', group: 'Everyday', label: 'ID Verifications', note: 'View only', paths: ['/basic-user/id-verifications'] },
  { id: 'chat', group: 'Everyday', label: 'Support Chat', note: 'Read and answer players', paths: ['/basic-user/chat'] },
  { id: 'phone_changes', group: 'Players', label: 'New phone numbers', note: 'Approve or refuse a changed number', paths: ['/basic-user/approvals'] },
  { id: 'signup_problems', group: 'Players', label: 'Sign Up Problems', note: 'Who got stuck signing up', paths: ['/basic-user/signup-problems'], work: true },
  { id: 'scanner', group: 'Players', label: 'Sign Up Scanner', note: 'Scan a player’s sign-up code', paths: ['/basic-user/scan'], work: true },
  { id: 'manage_players', group: 'Players', label: 'Full control of players', note: 'Set tiers, unlock bonuses and delete players for good', needs: 'edit_players', paths: ['/basic-user/customers'], work: true },
  { id: 'transactions', group: 'Players', label: 'All Transactions', note: 'Every deposit in this game room', paths: ['/basic-user/transactions'], work: true },
  { id: 'credit_requests', group: 'Points and rewards', label: 'Game Credit Requests', note: 'Complete or reject claims', paths: ['/basic-user/game-credit'], work: true },
  { id: 'change_credit', group: 'Points and rewards', label: 'Change game credit settings', note: 'What points are worth and the amounts', needs: 'game_credit', paths: ['/basic-user/game-credit-configuration'], work: true },
  { id: 'game_accounts', group: 'Players', label: 'Game Accounts', note: 'Answer requests and send logins', paths: ['/basic-user/game-accounts'], work: true },
  { id: 'change_tiers', group: 'Points and rewards', label: 'Change tiers', note: 'Tier amounts, days and free tiers', needs: 'tiers', paths: ['/basic-user/tiers'], work: true },
  { id: 'change_missions', group: 'Points and rewards', label: 'Change Daily Missions', note: 'Add, change and delete missions', needs: 'missions', paths: ['/basic-user/missions'], work: true },
  { id: 'give_birthday', group: 'Points and rewards', label: 'Give Birthday Freeplay', note: 'Mark it given and correct birthdays', needs: 'birthday', paths: ['/basic-user/birthday-freeplay'], work: true },
  { id: 'check_ids', group: 'Players', label: 'Check IDs', note: 'See the ID, approve or reject', needs: 'ids', paths: ['/basic-user/id-verifications'], work: true },
  { id: 'cashback', group: 'Points and rewards', label: 'Cashback', note: 'See and change it', paths: ['/basic-user/cashback'], work: true },
  { id: 'promos', group: 'Points and rewards', label: 'Promos', note: 'Start, change and stop promos', paths: ['/basic-user/promos'], work: true },
  { id: 'daily_spin', group: 'Points and rewards', label: 'Daily Spin', note: 'See and change the wheel', paths: ['/basic-user/daily-spin'], work: true },
  { id: 'referrals', group: 'Points and rewards', label: 'Refer a Friend', note: 'Approve bonuses and change the rules', paths: ['/basic-user/referrals'], work: true },
  { id: 'community', group: 'Game room', label: 'Community Feed', note: 'Post, approve and remove posts', paths: ['/basic-user/community'], work: true },
  { id: 'lounge', group: 'Game room', label: 'Lounge Reports', note: 'Answer reports and block players', paths: ['/basic-user/lounge-reports'], work: true },
  { id: 'banners', group: 'Game room', label: 'Home Banners', note: 'Banners, logo and community name', paths: ['/basic-user/banners'], work: true },
  { id: 'games', group: 'Game room', label: 'Arrange Games', note: 'Their order, and the points of the free games', paths: ['/basic-user/games'], work: true },
  { id: 'messages', group: 'Game room', label: 'Send a Message', note: 'Writes to all your players', paths: ['/basic-user/messages'], work: true },
  { id: 'analytics', group: 'Game room', label: 'Analytics', note: 'All numbers of this game room', paths: ['/basic-user/analytics'], work: true },
  { id: 'audit', group: 'Game room', label: 'Audit Logs', note: 'Who did what', paths: ['/basic-user/audit-logs'], work: true },
  { id: 'incidents', group: 'Game room', label: 'Incident Reports', note: 'Calls for a manager', paths: ['/basic-user/incident-reports'], work: true },
  { id: 'feature_requests', group: 'Game room', label: 'Request a Feature', note: 'Asks for something new in your name', paths: ['/basic-user/feature-requests'], work: true },
]
export const AREA_GROUPS = ['Everyday', 'Players', 'Points and rewards', 'Game room']

// What an account has that nobody chose anything for.
const USUAL = STAFF_AREAS.filter((area) => area.group === 'Everyday').map((area) => area.id)
export const isUsualAccess = (access) => !access || (access.length === USUAL.length && USUAL.every((id) => access.includes(id)))

// `access` is null for the usual pages, else a list of area names. Home and Settings are always open.
export const mayUse = (access, area) => (access || USUAL).includes(area)

const areasOf = (path) => {
  const page = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()
  return STAFF_AREAS.filter((area) => area.paths.some((own) => page === own || page.startsWith(`${own}/`)))
}

export function mayOpenPage(access, path) {
  const areas = areasOf(path)
  return !areas.length || areas.some((area) => mayUse(access, area.id))
}

// The page opens as supervisors have it, with everything that can be done there.
export const worksHere = (access, path) => areasOf(path).some((area) => area.work && mayUse(access, area.id))

// Ticking or clearing one box. Some need another one (changing details needs seeing the players): ticking
// takes that along, and clearing it clears those that need it.
export function toggleArea(access, id) {
  const next = new Set(access)
  const add = (area) => { next.add(area); const needs = STAFF_AREAS.find((item) => item.id === area)?.needs; if (needs) add(needs) }
  const drop = (area) => { next.delete(area); STAFF_AREAS.filter((item) => item.needs === area).forEach((item) => drop(item.id)) }
  if (next.has(id)) drop(id)
  else add(id)
  return STAFF_AREAS.map((area) => area.id).filter((area) => next.has(area))
}

// "Player Details, Support Chat", or "Everything".
export const accessText = (access) => (access.length === STAFF_AREAS.length ? 'Everything' : STAFF_AREAS.filter((area) => access.includes(area.id)).map((area) => area.label).join(', '))

// For the Audit Log: what a change of access gave and what it took away.
export function accessChange(from, to) {
  const [before, after] = [from, to].map((list) => String(list ?? '').split(/,\s*/))
  const lines = [['Given', after.filter((id) => !before.includes(id))], ['Taken away', before.filter((id) => !after.includes(id))]]
  return lines.map(([name, ids]) => ({ name, value: accessText(ids) })).filter((line) => line.value)
}

export const StaffAccessContext = createContext(null)
export const useStaffAccess = () => useContext(StaffAccessContext)

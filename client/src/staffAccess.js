import { createContext, useContext } from 'react'

// What a basic user may open, chosen by the game room's master on the Staff page. The server refuses
// the rest (server/staffAccess.js, the same names); here its pages and menu items are left out.
export const STAFF_AREAS = [
  { id: 'players', label: 'Player Details', note: 'See players, deposits and history', paths: ['/basic-user/customers'] },
  { id: 'edit_players', label: 'Change player details', note: 'Name, email and IDs, or reject', needs: 'players', paths: [] },
  { id: 'approve_players', label: 'Approve new players', note: 'See who is waiting, approve or reject', paths: ['/basic-user/approvals'] },
  { id: 'tiers', label: 'Rewards & Tiers', note: 'View only', paths: ['/basic-user/tiers'] },
  { id: 'game_credit', label: 'Game Credit Configuration', note: 'View only', paths: ['/basic-user/game-credit-configuration'] },
  { id: 'missions', label: 'Daily Missions', note: 'View only', paths: ['/basic-user/missions'] },
  { id: 'birthday', label: 'Birthday Freeplay', note: 'View only', paths: ['/basic-user/birthday-freeplay'] },
  { id: 'ids', label: 'ID Verifications', note: 'View only', paths: ['/basic-user/id-verifications'] },
  { id: 'chat', label: 'Support Chat', note: 'Read and answer players', paths: ['/basic-user/chat'] },
]

// Approving new players is only for those it was ticked for: an account with "everything" does not have it.
const USUAL = STAFF_AREAS.map((area) => area.id).filter((id) => id !== 'approve_players')
export const isUsualAccess = (access) => !access || (access.length === USUAL.length && USUAL.every((id) => access.includes(id)))

// `access` is null for the usual pages, else a list of area names. Home and Settings are always open.
export const mayUse = (access, area) => (access || USUAL).includes(area)

export function mayOpenPage(access, path) {
  const page = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()
  const area = STAFF_AREAS.find((item) => item.paths.includes(page))
  return !area || mayUse(access, area.id)
}

// Ticking or clearing one box. Changing details needs seeing the players, so the two move together.
export function toggleArea(access, id) {
  const on = !access.includes(id)
  const next = new Set(access)
  if (on) next.add(id)
  else next.delete(id)
  if (on && id === 'edit_players') next.add('players')
  if (!on && id === 'players') next.delete('edit_players')
  return STAFF_AREAS.map((area) => area.id).filter((area) => next.has(area))
}

export const StaffAccessContext = createContext(null)
export const useStaffAccess = () => useContext(StaffAccessContext)

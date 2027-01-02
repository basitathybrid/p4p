import { useState } from 'react'

// The supervisors' tools in sections, as in Damian's picture of 2027-01-01, each section from A to Z.
// The Quick Actions tiles (phones and tablets) and the side menu (computers) both follow this list.
export const STAFF_SECTIONS = [
  { id: 'overview', title: 'Overview', tools: ['Home', 'Analytics'] },
  { id: 'requests', title: 'Requests & approvals', tools: ['Members Approval', 'Game Credit', 'Game Credit Requests', 'ID Verifications', 'Sign Up Problems', 'Lounge Reports', 'Incident Reports'] },
  { id: 'players', title: 'Players & support', tools: ['Player Details', 'Inactive Accounts', 'Game Accounts', 'Sign Up Scanner', 'Support Chat', 'Send a Message'] },
  { id: 'rewards', title: 'Rewards & promos', tools: ['Promos', 'Daily Spin', 'Monthly Leaderboard', 'Cashback', 'Daily Missions', 'Birthday Freeplay', 'Refer a Friend', 'Tier Configuration'] },
  { id: 'games', title: 'Games & content', tools: ['Home Banners', 'Arrange Games', 'Community Feed', 'Game Room Features'] },
  { id: 'money', title: 'Money & PayFe', tools: ['All Transactions', 'Game Credit Configuration', 'PayFe Sync'], closed: true },
  { id: 'team', title: 'Team & system', tools: ['Staff', 'Chat Strikes', 'Audit Logs', 'Settings', 'Feature Requests', 'Request a Feature'], closed: true },
]

// Only sections with something in them. A tool that is in no section still shows, in the last one.
export function inSections(items) {
  const known = new Set(STAFF_SECTIONS.flatMap((section) => section.tools))
  const last = STAFF_SECTIONS.at(-1).id
  return STAFF_SECTIONS
    .map((section) => ({
      ...section,
      items: items
        .filter((item) => section.tools.includes(item.label) || (section.id === last && !known.has(item.label)))
        .sort((a, b) => a.label.localeCompare(b.label, 'en')),
    }))
    .filter((section) => section.items.length > 0)
}

const KEY = 'p4p_supervisor_sections'
export function readSections(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY))
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

// What this person opened and closed, kept on the device. Until then a section is as the list says,
// and the one with the page they are on is open.
export function useStaffSections() {
  const [saved, setSaved] = useState(() => readSections(window.localStorage))
  const isOpen = (section, hasPage = false) => saved[section.id] ?? (hasPage || !section.closed)
  const setOpen = (section, open) => {
    const next = { ...saved, [section.id]: open }
    setSaved(next)
    try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* Private window: only until the page closes. */ }
  }
  return { isOpen, setOpen }
}

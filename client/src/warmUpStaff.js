import config from './config'
import { POPULAR_GAMES } from './data/popularGames'
import { recallStaffData, rememberStaffData } from './staffMemory'

// The order of the games for the room the supervisor works in. Only the master account may ask.
export async function requestGameOrder(options = {}) {
  const response = await fetch(config.REST_API.Games.ManageOrder, {
    cache: 'no-store', ...options, headers: { Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { status: response.status })
  return data
}

let pictures = null

// Loads what the Arrange Games page needs before it is opened.
export function warmUpMasterPages() {
  pictures ||= POPULAR_GAMES.map((game) => Object.assign(new Image(), { src: game.small }))
  if (recallStaffData('supervisor', 'gameOrder')) return
  const token = localStorage.getItem('p4p_supervisor_token')
  requestGameOrder().then((data) => {
    // Another game room was opened meanwhile, or the page has already loaded it.
    if (localStorage.getItem('p4p_supervisor_token') !== token || recallStaffData('supervisor', 'gameOrder')) return
    rememberStaffData('supervisor', 'gameOrder', data.order)
  }).catch(() => {})
}

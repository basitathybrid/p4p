import { staffToken } from './staffRole'
import config from './config'
import { POPULAR_GAMES } from './data/popularGames'
import { recallStaffData, rememberStaffData } from './staffMemory'

// The orders of the games ({ order, mini, new }) for the room the supervisor works in. Only the master account may ask.
export async function requestGameOrder(options = {}) {
  const response = await fetch(config.REST_API.Games.ManageOrder, {
    cache: 'no-store', ...options, headers: { Authorization: `Bearer ${staffToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { status: response.status })
  return data
}

export const gameOrders = (data) => ({ order: data.order || [], mini: data.mini || [], new: data.new || [] })

let pictures = null

// Loads what the Arrange Games page needs before it is opened.
export function warmUpMasterPages() {
  pictures ||= POPULAR_GAMES.map((game) => Object.assign(new Image(), { src: game.small }))
  if (recallStaffData('supervisor', 'gameOrders')) return
  const token = staffToken()
  requestGameOrder().then((data) => {
    // Another game room was opened meanwhile, or the page has already loaded it.
    if (staffToken() !== token || recallStaffData('supervisor', 'gameOrders')) return
    rememberStaffData('supervisor', 'gameOrders', gameOrders(data))
  }).catch(() => {})
}

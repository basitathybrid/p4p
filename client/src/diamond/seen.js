// "Diamond status unlocked" (DiamondShow.jsx) is shown one time. The server keeps that; a player whose connection
// failed at the end is not shown it again in this visit, only the saving is tried again.
import config from '../config'
import { recallCustomerData, rememberCustomerData } from '../customerCache'

const token = () => window.localStorage.getItem('p4p_customer_token') || ''
let shownTo = null

export const isShown = () => shownTo !== null && shownTo === token()

export function saveSeen() {
  shownTo = token()
  const session = recallCustomerData('session')
  if (session?.diamondShow) rememberCustomerData('session', { ...session, diamondShow: null })
  return fetch(config.REST_API.Customer.DiamondSeen, { method: 'POST', headers: { Authorization: `Bearer ${shownTo}` } }).catch(() => {})
}

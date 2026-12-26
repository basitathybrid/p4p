import config from './config'
import { recallCustomerData, rememberCustomerData } from './customerCache'

// What the Transactions page keeps from an answer of the server.
export const transactionsState = (data) => ({
  loading: false,
  error: '',
  status: data.status,
  application: data.application,
  transactions: data.transactions || [],
  pagination: data.pagination,
})

async function warm(key, url, shape = (data) => data) {
  if (recallCustomerData(key)) return
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` }, cache: 'no-store' })
    if (response.ok && !recallCustomerData(key)) rememberCustomerData(key, shape(await response.json()))
  } catch {
    // The page loads it itself when it is opened.
  }
}

// Loads the pages players open most before they open them, so these show at once.
export function warmUpPlayerPages(withCredit) {
  if (withCredit) warm('gameCredit', config.REST_API.GameCredit.Me)
  warm('transactions', `${config.REST_API.Customer.Transactions}?page=1`, transactionsState)
}

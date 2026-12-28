// The cashback strip on the player's home page: what a deposit gives them, and what is on its way.
import { cashbackNote, formatCashback } from './cashback.js'

// `cashback` is the player's own answer from the API, or null when it is off. Null when there is
// nothing to show. The balance is the cashback staff have not loaded into the player's game yet.
export function homeEarn(cashback) {
  const current = cashback?.enabled ? cashback.current : null
  const due = Number(cashback?.due) || 0
  const earning = current?.rateNow > 0
  if (!earning && due <= 0) return null
  return {
    rate: earning ? `${current.rateNow}%` : '',
    balance: formatCashback(due),
    // Only what the player must know: it has not started yet, or they reached the limit.
    note: earning && (!current.counting || current.limited) ? cashbackNote(current) : '',
  }
}

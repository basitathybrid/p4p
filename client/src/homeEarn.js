// The cashback strip on the player's home page: what a deposit gives them, and what they earned.
import { cashbackNote, formatCashback } from './cashback.js'

// `cashback` is the player's own answer from the API, or null when it is off. Null when there is
// nothing to show. What they earned is part of their points already.
export function homeEarn(cashback) {
  const current = cashback?.enabled ? cashback.current : null
  if (!(current?.rateNow > 0)) return null
  return {
    rate: `${current.rateNow}%`,
    earned: formatCashback(cashback.earned),
    // Only what the player must know: it has not started yet, or they reached the limit.
    note: !current.counting || current.limited ? cashbackNote(current) : '',
  }
}

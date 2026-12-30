// Transactions reach us from PayFe and from uploaded files, each with its own spelling ("COMPLETED",
// "Completed", "Reject"). Players and staff always read one: "Completed", "Rejected".
const SAME = { reject: 'rejected', canceled: 'cancelled', complete: 'completed', refund: 'refunded' }

const plain = (value) => {
  const word = String(value ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ')
  return SAME[word] || word
}

export function transactionWord(value) {
  const word = plain(value)
  return word ? word[0].toUpperCase() + word.slice(1) : '—'
}

export function transactionTone(status) {
  const word = plain(status)
  if (word === 'completed') return 'green'
  return ['failed', 'cancelled', 'rejected', 'declined', 'expired'].includes(word) ? 'red' : 'orange'
}

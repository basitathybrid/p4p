// "10:19 AM ET" → "10:19 AM", "Yesterday, 9:00 PM ET" → "Yesterday", "Dec 28, …" → "Dec 28": there is little room in a list.
export const inboxTime = (text) => (text.includes(', ') ? text.split(', ')[0] : text.replace(/ ET$/, ''))

// Cuts a message into parts, marking the words that were searched for. A long message starts near the first of them.
export function markWords(text, search, room = 110) {
  const words = search.trim().split(/\s+/).filter(Boolean).slice(0, 6).sort((a, b) => b.length - a.length)
  if (!words.length) return [{ text, hit: false }]
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu')
  const first = text.search(pattern)
  const from = first > 24 ? text.lastIndexOf(' ', first - 12) + 1 || first - 12 : 0
  const cut = `${from ? '…' : ''}${text.slice(from, from + room + 60)}`
  return cut.split(pattern).map((part, index) => ({ text: part, hit: index % 2 === 1 })).filter((part) => part.text)
}

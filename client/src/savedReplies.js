// The staff's saved replies in the support chat: filling in names, finding one, and the /shortcut.

export const LIMITS = { title: 60, shortcut: 25, body: 3000 }

export const TOKENS = [
  { token: '{first name}', label: 'Player first name' },
  { token: '{full name}', label: 'Player full name' },
  { token: '{my name}', label: 'My name' },
  { token: '{game room}', label: 'Game room' },
]

// Without a known player name it reads "Hi there".
export function fillReply(body, { playerName = '', myName = '', gameRoom = '' }) {
  const player = playerName.trim()
  const values = { 'first name': player.split(/\s+/)[0] || 'there', 'full name': player || 'there', 'my name': myName, 'game room': gameRoom }
  return body.replace(/\{(first name|full name|my name|game room)\}/gi, (match, name) => values[name.toLowerCase()])
}

export function searchReplies(replies, search) {
  const words = search.trim().toLowerCase().replace(/^\//, '').split(/\s+/).filter(Boolean)
  return replies.filter((reply) => {
    const all = `${reply.title} ${reply.shortcut} ${reply.body}`.toLowerCase()
    return words.every((word) => all.includes(word))
  })
}

// What was typed after "/", while the message is nothing else; otherwise null.
export function slashSearch(text) {
  const match = /^\/(\S*)$/.exec(text)
  return match ? match[1].toLowerCase() : null
}

// The replies offered for "/pa": shortcuts that start with it first, then names that have it.
export function slashMatches(replies, typed, most = 6) {
  const byShortcut = replies.filter((reply) => reply.shortcut && reply.shortcut.startsWith(typed))
    .sort((left, right) => left.shortcut.length - right.shortcut.length)
  return [...byShortcut, ...replies.filter((reply) => !byShortcut.includes(reply) && reply.title.toLowerCase().includes(typed))].slice(0, most)
}

// The reply replaces a "/shortcut"; anything else already typed stays, with the reply after it.
export function withReply(text, reply) {
  const kept = slashSearch(text) === null ? text.trimEnd() : ''
  return kept ? `${kept}\n${reply}` : reply
}

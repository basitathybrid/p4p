// The wording around "Send a message" (SupervisorMessages.jsx).

const count = (value) => Number(value).toLocaleString('en-US')
export const playersText = (number) => `${count(number)} ${Number(number) === 1 ? 'player' : 'players'}`

export function reachText({ players, phones }) {
  if (!players) return 'Nobody is in this group right now.'
  return `${playersText(players)} will see it under the bell. ${phones ? `${count(phones)} of them also ${phones === 1 ? 'gets' : 'get'} it on their phone.` : 'None of them have phone notifications on.'}`
}

// What still stops the message, or an empty string.
export function draftProblem({ title, message }, group) {
  if (!title.trim() || !message.trim()) return 'Write a title and a message.'
  if (!group?.players) return 'Choose a group with players in it.'
  return ''
}

export const EMPTY_DRAFT = Object.freeze({ title: '', message: '', group: 'everyone', page: '' })

// One key per message: pressing Send twice sends it once.
export const newRequestKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

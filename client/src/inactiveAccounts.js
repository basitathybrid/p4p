// The lists of the Inactive Accounts page, from the players as the server sent them. A banned number is only in the
// list of bans; a player can be in several of the others.
const inState = (player, state) => player.rooms.some((room) => room.state === state)

export const INACTIVE_TABS = [
  { id: 'inactive', name: 'Inactive', has: (player) => inState(player, 'inactive'), empty: 'No inactive players. Everybody has loaded in the last 30 days.' },
  { id: 'removed', name: 'Removed', has: (player) => inState(player, 'removed'), empty: 'Nobody is removed from a game room.' },
  { id: 'several', name: 'Several rooms', has: (player) => player.rooms.filter((room) => room.state !== 'removed').length > 1, empty: 'No player is in more than one game room.' },
]

export const inTab = (players, id) => {
  const tab = INACTIVE_TABS.find((item) => item.id === id)
  return tab ? players.filter((player) => !player.banned && tab.has(player)) : []
}

// What can be done with a player in one game room.
export const roomActions = (room) => ({
  inactive: [['remove', 'Remove'], ['open', 'Open for 30 days']],
  removed: [['back', 'Put back']],
}[room.state] || [])

// One player changed: the new one in the place of the old one, in a list that may not have them.
export const withPlayer = (players, player) => (player && players.some((item) => item.phone === player.phone)
  ? players.map((item) => (item.phone === player.phone ? player : item))
  : players)

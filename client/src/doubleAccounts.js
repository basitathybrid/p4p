// The search on the Double Accounts page: every word must be in the name, a room or an ID; digits also match the phone.
export function findDoubles(players, text) {
  const words = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return players
  const digits = String(text).replace(/\D/g, '')
  return players.filter((player) => {
    const all = [player.name, ...player.rooms.flatMap((room) => [room.name, room.mobileId, room.playerId])].join(' ').toLowerCase()
    return words.every((word) => all.includes(word)) || (digits.length > 2 && !/[a-z]/i.test(text) && String(player.phone).includes(digits))
  })
}

// One phone number, one game room (Damian, 2027-01-02): only a player whom no room has can still add one.
export const mayAddRoom = (rooms) => !rooms.some((room) => room.status !== 'rejected')

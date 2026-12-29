// Swiping a row to the right shows its Remove button. A row that may not be removed only gives a
// little and goes back.
export const REVEAL = 104
const START = 8

// What a finger is doing: null while it has hardly moved, then 'swipe' or 'scroll'.
export const swipeKind = (across, down) => {
  if (Math.max(Math.abs(across), Math.abs(down)) < START) return null
  return Math.abs(across) > Math.abs(down) ? 'swipe' : 'scroll'
}

// How far the row stands to the right. `from` is where it stood when the finger came down.
export const swipeOffset = (from, across, allowed) => {
  if (!allowed) return Math.min(30, Math.max(0, across * .3))
  return Math.min(REVEAL + 14, Math.max(0, from + across))
}

// Where the row rests when the finger lifts, and whether to say why it cannot be removed.
export const swipeEnd = (from, across, allowed) => {
  if (!allowed) return { rest: 0, refused: across >= 50 }
  return { rest: from + across >= REVEAL / 2 ? REVEAL : 0, refused: false }
}

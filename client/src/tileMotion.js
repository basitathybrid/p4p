// The Quick Actions tiles move one after another, once in every round of 10 seconds.
export const ROUND_SECONDS = 10
const IN_VIEW = 6 // the two rows a phone shows while the tiles scroll

// When a tile's turn starts. While only two rows show, the rows further down take their turns
// together with the ones on screen, so there is always something moving in view.
export function tileTurn(index, count, showAll) {
  const turns = showAll ? count : Math.min(count, IN_VIEW)
  return Number((((index % turns) * ROUND_SECONDS) / turns).toFixed(2))
}

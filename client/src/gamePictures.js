import { POPULAR_GAMES } from './data/popularGames'

// Fetches the games' pictures shortly after a player's page has opened, so they are already
// there when the player taps Games. The pictures are kept, so the browser does not drop them.
let kept = null

export function warmGamePictures(waitMs = 400) {
  if (kept || typeof Image === 'undefined') return undefined
  const timer = setTimeout(() => {
    kept = POPULAR_GAMES.map((game) => {
      const picture = new Image()
      picture.src = game.image
      picture.decode?.().catch(() => {})
      return picture
    })
  }, waitMs)
  return () => clearTimeout(timer)
}

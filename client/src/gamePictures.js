import { COMING_SOON, LOCKED_GAMES, MINI_GAMES, TILE_SIZES, tilePicture } from './data/gameTiles'
import { POPULAR_GAMES } from './data/popularGames'

// Fetches the games' pictures shortly after a player's page has opened, so they are already
// there when the player taps Games. The pictures are kept, so the browser does not drop them.
let kept = null

export function warmGamePictures(waitMs = 400) {
  if (kept || typeof Image === 'undefined') return undefined
  const timer = setTimeout(() => {
    // In the order the page shows them, in the size this screen takes.
    const tiles = [...MINI_GAMES.map(({ id }) => [id, 'mini']), ...LOCKED_GAMES.map((id) => [id, 'soon']), ...POPULAR_GAMES.map(({ id }) => [`${id}-big`, 'big']), ...[...POPULAR_GAMES, ...COMING_SOON].map(({ id }) => [id, 'tile'])]
    kept = [...POPULAR_GAMES.map((game) => ({ src: game.image })), ...tiles.map(([id, kind]) => ({ ...tilePicture(id), sizes: TILE_SIZES[kind] }))].map(({ src, srcSet, sizes }) => {
      const picture = new Image()
      if (srcSet) { picture.sizes = sizes; picture.srcset = srcSet }
      picture.src = src
      picture.decode?.().catch(() => {})
      return picture
    })
  }, waitMs)
  return () => clearTimeout(timer)
}

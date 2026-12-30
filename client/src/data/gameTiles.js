// The painted tiles of the Games page, by game id: `tiles/<id>.jpg` for the lists, `<id>-big.jpg`
// for the two big ones in the slider. `small/` holds the same pictures for phones.
const urls = (files) => Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop().replace('.jpg', ''), url]))
const large = urls(import.meta.glob('../assets/games/tiles/*.jpg', { eager: true, query: '?url', import: 'default' }))
const small = urls(import.meta.glob('../assets/games/tiles/small/*.jpg', { eager: true, query: '?url', import: 'default' }))

export function tilePicture(id) {
  const big = id.endsWith('-big')
  return { src: large[id], srcSet: `${small[id]} ${big ? 540 : 270}w, ${large[id]} ${big ? 800 : 540}w` }
}

// How wide each kind of tile is drawn, for the browser to choose the small or the large picture.
export const TILE_SIZES = {
  mini: '(min-width: 1025px) 200px, (min-width: 761px) 160px, 22vw',
  big: '(min-width: 1025px) 380px, 46vw',
  tile: '(min-width: 1280px) 140px, (min-width: 1025px) 240px, 23vw',
}

// Shown under the games, not open yet.
export const COMING_SOON = [
  { id: 'lucky-sevens', name: 'Lucky Sevens' },
  { id: 'zeus', name: 'Zeus' },
  { id: 'phoenix', name: 'Phoenix' },
  { id: 'diamond', name: 'Diamond' },
]

// The free points games of the panel at the top. A game says "Coming soon" until it has a `to`,
// the page it opens on; then its button says "Free points".
export const MINI_GAMES = [
  { id: 'kingz-run', name: 'Kingz Run' },
  { id: 'dragon-flight', name: 'Dragon Flight' },
  { id: 'bandit-heist', name: 'Bandit Heist' },
  { id: 'rhino-rampage', name: 'Rhino Rampage' },
]
export const MINI_GAMES_WEEK = { points: 500, tier: 'Bronze' }

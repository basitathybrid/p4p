// The painted tiles of the Games page, by game id: `tiles/<id>.jpg` for the lists, `<id>-big.jpg`
// for the two big ones in the slider. `small/` holds the same pictures for phones.
const urls = (files) => Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop().replace('.jpg', ''), url]))
const large = urls(import.meta.glob('../assets/games/tiles/*.jpg', { eager: true, query: '?url', import: 'default' }))
const small = urls(import.meta.glob('../assets/games/tiles/small/*.jpg', { eager: true, query: '?url', import: 'default' }))

export function tilePicture(id) {
  const big = id.endsWith('-big')
  return { src: large[id], srcSet: `${small[id]} ${big ? 560 : 320}w, ${large[id]} ${big ? 960 : 640}w` }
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

// The free points games of the panel at the top. A game with a `play` address is one of our own, in
// public/play: it opens on its page, /customer/games/<id>. The others say "Coming soon".
// `points` is true only for a game whose points the server counts and gives; the rest say "Play now".
export const MINI_GAMES = [
  { id: 'knockout-kang', name: 'Knockout Kang', play: '/play/knockout-kang/index.html' },
  { id: 'gorilla-smash', name: 'Gorilla Smash', play: '/play/gorilla-smash/index.html' },
  { id: 'kingz-run', name: 'Kingz Run' },
  { id: 'dragon-flight', name: 'Dragon Flight' },
  { id: 'bandit-heist', name: 'Bandit Heist' },
  { id: 'rhino-rampage', name: 'Rhino Rampage' },
]
export const MINI_GAMES_WEEK = { points: 500, tier: 'Bronze' }

export const miniGame = (id) => MINI_GAMES.find((game) => game.play && game.id === id) || null

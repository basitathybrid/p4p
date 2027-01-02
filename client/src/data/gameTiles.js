// The painted tiles of the Games page, by game id: `tiles/<id>.jpg` for the lists, `<id>-big.jpg`
// for the two big ones in the slider. `small/` holds the same pictures for phones. `<id>-tall.jpg` are the high cards of the free games panel.
const urls = (files) => Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop().replace('.jpg', ''), url]))
const large = urls(import.meta.glob('../assets/games/tiles/*.jpg', { eager: true, query: '?url', import: 'default' }))
const small = urls(import.meta.glob('../assets/games/tiles/small/*.jpg', { eager: true, query: '?url', import: 'default' }))

export function tilePicture(id) {
  const big = id.endsWith('-big')
  if (id.endsWith('-tall')) return { src: large[id], srcSet: `${small[id]} 480w, ${large[id]} ${id.startsWith('soon-') ? 640 : 720}w` }
  return { src: large[id], srcSet: `${small[id]} ${big ? 560 : 320}w, ${large[id]} ${big ? 960 : id.startsWith('soon-') ? 560 : 640}w` }
}

// How wide each kind of tile is drawn, for the browser to choose the small or the large picture.
export const TILE_SIZES = {
  mini: '(min-width: 1025px) 200px, (min-width: 761px) 160px, 22vw',
  soon: '(min-width: 1025px) 200px, (min-width: 761px) 160px, 22vw',
  tall: '(min-width: 1025px) 190px, (min-width: 700px) 170px, 40vw',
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

// The free points games of the panel at the top. Each is one of our own, in public/play: it opens on
// its page, /customer/games/<id>.
// Their points are counted by the server: a new game needs a line in GAMES of server/miniGames.js too.
export const MINI_GAMES = [
  { id: 'knockout-kang', name: 'Knockout Kang', play: '/play/knockout-kang/index.html' },
  { id: 'gorilla-smash', name: 'Gorilla Smash', play: '/play/gorilla-smash/index.html' },
  // `levels`: it asks for each level and sends its moves (levelGame.js). `upright`: also played on an upright phone.
  { id: 'perk-pop', name: 'Perk Pop', play: '/play/perk-pop/index.html', levels: true, upright: true },
  // `daily`: one prize a day for a finished run; its spins are checked like Perk Pop's moves.
  { id: 'stellas-magic-rose', name: 'Stella’s Magic Rose', play: '/play/stellas-magic-rose/index.html', levels: true, daily: true, upright: true },
  { id: 'candy-cartel', name: 'Candy Cartel', play: '/play/candy-cartel/index.html', levels: true, daily: true, upright: true },
  { id: 'ring-queenz', name: 'Ring Queenz', play: '/play/ring-queenz/index.html', levels: true, upright: true },
]

// The locked tiles after them: a closed, chained chest that shows nothing of the game in it. Never put a coming game's name or picture here: players can read what the app holds.
export const LOCKED_GAMES = ['soon-1', 'soon-2']

export const miniGame = (id) => MINI_GAMES.find((game) => game.id === id) || null

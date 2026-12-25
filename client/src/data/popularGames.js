import goldenDragonImg from '../assets/games/golden-dragon.png'
import magicCityImg from '../assets/games/magic-city.png'
import ultraPandaImg from '../assets/games/ultra-panda.png'
import vblinkImg from '../assets/games/vblink.png'

// Shared by the customer dashboard's Popular Games card and the Popular Games page.
// `effect` is the small animation over the logo on the home page (see GameEffect). It belongs to
// the picture, so change it together with `image`.
export const POPULAR_GAMES = [
  // `slug` means the game plays inside our site with a player lounge, at /customer/games/<slug>.
  { name: 'Golden Dragon', slug: 'golden-dragon', image: goldenDragonImg, effect: 'embers', url: 'https://playgd.mobi' },
  { name: 'Magic City', image: magicCityImg, effect: 'magic', url: 'https://www.magiccity777.com' },
  { name: 'Ultrathunder', image: ultraPandaImg, effect: 'leaves', url: 'https://www.ultrathunder.mobi' },
  { name: 'Dragon Fury', image: vblinkImg, effect: 'neon', url: 'https://www.dragonfury.club' },
  { name: 'Play4Poker', image: '/assets/games/Play4Poker.jpg', effect: 'suits', url: 'https://4king.poker' },
]

export function getLoungeGame(slug) {
  return POPULAR_GAMES.find((game) => game.slug && game.slug === slug) || null
}

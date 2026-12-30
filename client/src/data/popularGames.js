import goldenDragonImg from '../assets/games/golden-dragon.png'
import magicCityImg from '../assets/games/magic-city.png'
import ultraPandaImg from '../assets/games/ultra-panda.png'
import vblinkImg from '../assets/games/vblink.png'
import fourKingPokerImg from '../assets/games/four-king-poker.jpg'
import goldenDragonSmall from '../assets/games/small/golden-dragon.png'
import magicCitySmall from '../assets/games/small/magic-city.png'
import ultraPandaSmall from '../assets/games/small/ultra-panda.png'
import vblinkSmall from '../assets/games/small/vblink.png'
import fourKingPokerSmall from '../assets/games/small/four-king-poker.jpg'

// Shared by the customer dashboard's Popular Games card and the Popular Games page.
// `effect` is the small animation over the logo on the home page (see GameEffect). It belongs to
// the picture, so change it together with `image`.
// `small` is the same picture for lists, 288 pixels wide. `size` is the picture's width and height, so its place is kept before it has loaded.
// `alsoCalled` is the name painted on the picture, for the search on the Games page.
// This is the usual order; a room's owner can change it (see gameOrder.js). Keep each `id` as it is:
// the saved orders use it.
export const POPULAR_GAMES = [
  // `slug` means the game has a player lounge, at /customer/games/<slug>. It plays inside our page there,
  // unless `opensApart`: Golden Dragon cannot sign players in inside another website. Before each
  // message to its server its code reads window.parent.gdDevice, which browsers forbid there, so OK
  // stayed grey for ever. Take `opensApart` away only after its makers have fixed that.
  { id: 'golden-dragon', name: 'Golden Dragon', slug: 'golden-dragon', opensApart: true, image: goldenDragonImg, small: goldenDragonSmall, size: [1000, 394], effect: 'embers', url: 'https://playgd.mobi' },
  { id: 'magic-city', name: 'Magic City', image: magicCityImg, small: magicCitySmall, size: [640, 252], effect: 'magic', url: 'https://www.magiccity777.com' },
  { id: 'ultrathunder', name: 'Ultrathunder', alsoCalled: 'Ultra Panda', image: ultraPandaImg, small: ultraPandaSmall, size: [640, 320], effect: 'leaves', url: 'https://www.ultrathunder.mobi' },
  { id: 'dragon-fury', name: 'Dragon Fury', alsoCalled: 'VBLink', image: vblinkImg, small: vblinkSmall, size: [640, 247], effect: 'neon', url: 'https://www.dragonfury.club' },
  { id: 'play4poker', name: '4 King Poker', image: fourKingPokerImg, small: fourKingPokerSmall, size: [640, 213], effect: 'suits', url: 'https://4king.poker' },
]

export const gamePicture = (name) => POPULAR_GAMES.find((game) => game.name === name)?.image

export function getLoungeGame(slug) {
  return POPULAR_GAMES.find((game) => game.slug && game.slug === slug) || null
}

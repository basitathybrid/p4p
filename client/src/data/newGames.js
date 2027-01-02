import candyPhone from '../assets/home/candy-phone.jpg'
import candyWide from '../assets/home/candy-wide.jpg'
import ringPhone from '../assets/home/ring-phone.jpg'
import ringWide from '../assets/home/ring-wide.jpg'
import stellaPhone from '../assets/home/stella-phone.jpg'
import stellaWide from '../assets/home/stella-wide.jpg'

// The mini games in the "New game" banner on Home, in their usual order; a room's owner can change it
// (Arrange Games). `win` is shown where the games give points, `plain` where they are for practice only.
// The pictures are 1290 x 900 for phones and 2000 x 620 with an empty left side for larger screens.
export const NEW_GAMES = [
  { id: 'stellas-magic-rose', name: 'Stella’s Magic Rose', title: 'Spin with the queen', win: 'Win free points every day.', plain: 'Match 3 to win.', phone: stellaPhone, wide: stellaWide },
  { id: 'candy-cartel', name: 'Candy Cartel', title: 'Spin with Coco', win: 'Win free points every day.', plain: 'Match 3 to win.', phone: candyPhone, wide: candyWide },
  { id: 'ring-queenz', name: 'Ring Queenz', title: 'Fight for the belt', win: 'Win free points every week.', plain: 'Beat all ten rivals.', phone: ringPhone, wide: ringWide },
]

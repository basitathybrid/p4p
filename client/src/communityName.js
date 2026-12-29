// The community name under the banner: the last word in gold, the others in silver. Little pictures
// (emoji) keep their own colours. `length` is how many times its font size the name is wide, so it can
// fill one line.
// How wide the capitals of our font are, in hundredths of its size.
const WIDTHS = { A: 68, B: 64, C: 75, D: 71, E: 59, F: 53, G: 74, H: 73, I: 30, J: 51, L: 54, M: 86, N: 73, O: 76, P: 65, Q: 76, T: 61, U: 73, V: 65, W: 99, Y: 63, 1: 45, 2: 60, 3: 59, 4: 62, 5: 59, 6: 62, 7: 54, 8: 62, 9: 62, '.': 30, ',': 30, "'": 30, '’': 30, '-': 45, '!': 32 }
const PICTURE = /\p{Extended_Pictographic}/u

export function nameParts(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean).map((text) => ({ text, look: PICTURE.test(text) ? 'picture' : 'silver' }))
  const letters = words.filter((word) => word.look === 'silver')
  if (letters.length > 1) letters.at(-1).look = 'gold'
  const wide = (letter) => (WIDTHS[letter.toUpperCase()] ?? 67) / 100 - 0.035
  const length = 0.12 + words.reduce((sum, { text, look }) => sum + (look === 'picture' ? 1.42 : [...text].reduce((total, letter) => total + wide(letter), 0)), 0) + Math.max(0, words.length - 1) * 0.17
  return { words, length: Math.max(6.8, Math.round(length * 100) / 100) }
}

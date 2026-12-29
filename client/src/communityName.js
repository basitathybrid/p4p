// The community name under the banner: the last word in gold, the others in silver. Little pictures
// (emoji) keep their own colours. `length` is how wide the name is, in letters, so it can fill one line.
const PICTURE = /\p{Extended_Pictographic}/u

export function nameParts(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean).map((text) => ({ text, look: PICTURE.test(text) ? 'picture' : 'silver' }))
  const letters = words.filter((word) => word.look === 'silver')
  if (letters.length > 1) letters.at(-1).look = 'gold'
  const length = words.reduce((sum, { text, look }) => sum + (look === 'picture' ? 2 : [...text].length), 0) + Math.max(0, words.length - 1) * 0.4
  return { words, length: Math.max(8, length) }
}

// Perk Pass, the player's profile card: its QR code, links and names.
import qrcode from 'qrcode-generator'
import { referralLink } from './referrals.js'

// What the QR code opens on a phone's camera: sign-up in this game room. With Refer a Friend on it
// is the player's own invitation; otherwise "pass" only says whose card it is.
export function passLink(origin, { roomCode, code, referrals }) {
  return referrals ? referralLink(origin, roomCode, code) : `${origin}/signup?room=${encodeURIComponent(roomCode)}&pass=${encodeURIComponent(code)}`
}

// The QR code on the player's own screen also holds the mark that lets staff add them (the server's
// signupScan.js). The link they copy or share never has it.
export const screenLink = (link, mark) => (mark ? `${link}&t=${encodeURIComponent(mark)}` : link)

const LOGO_PART = 0.24 // the lion covers this part of the width; level H can lose 30% of the squares

// The QR code as one drawing, sharp at every size: { size, squares, eyes, logo } in squares.
export function qrDrawing(text) {
  const code = qrcode(0, 'H')
  code.addData(text)
  code.make()
  const size = code.getModuleCount()
  const eyes = [[0, 0], [size - 7, 0], [0, size - 7]]
  const wide = Math.ceil(size * LOGO_PART) | 1
  const logo = { at: (size - wide) / 2, wide }
  const inEye = (x, y) => eyes.some(([left, top]) => x >= left && x < left + 7 && y >= top && y < top + 7)
  const inLogo = (x, y) => x >= logo.at && x < logo.at + wide && y >= logo.at && y < logo.at + wide
  const dark = (x, y) => x < size && !inEye(x, y) && !inLogo(x, y) && code.isDark(y, x)
  let squares = ''
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!dark(x, y)) continue
      const from = x
      while (dark(x + 1, y)) x += 1
      squares += `M${from} ${y}h${x + 1 - from}v1H${from}z`
    }
  }
  return { size, squares, eyes, logo }
}

// "Rosa Maria Diaz" -> ['Rosa', 'Maria Diaz'], for the two lines on the card.
export function nameLines(name) {
  const [first = 'Member', ...rest] = String(name || '').trim().split(/\s+/).filter(Boolean)
  return [first, rest.join(' ')]
}

// The page behind what the player wrote, or null when it is only a name.
export function socialLink(site, value) {
  const text = String(value || '').trim()
  if (!text) return null
  if (site === 'facebook') return /^https:\/\/(?:[a-z0-9-]+\.)*(?:facebook|fb)\.com\//i.test(text) ? text : null
  const name = text.replace(/^@/, '')
  if (site === 'instagram') return /^[a-z0-9._]{1,30}$/i.test(name) ? `https://www.instagram.com/${name}/` : null
  return /^[a-z0-9_]{3,32}$/i.test(name) ? `https://t.me/${name}` : null
}

// Phones allow sound only when it is asked for during a touch: the tap on the game room.
// Once opened it stays the app's own until the app is closed, and only rests between the shows (the gorilla, the
// Diamond show), so the next one can be heard without another touch where the phone allows that.

let context = null
let rest = 0

// Called inside the tap.
export function openSound() {
  clearTimeout(rest)
  try {
    if (!context || context.state === 'closed') context = new (window.AudioContext || window.webkitAudioContext)()
    if (context.state !== 'running') {
      const opened = context.resume().catch(() => {})
      // Some iPhones open the sound only when something is played inside the touch, so a silent moment is.
      const silent = context.createBufferSource()
      silent.buffer = context.createBuffer(1, 1, 22050)
      silent.connect(context.destination)
      silent.start(0)
      return opened
    }
  } catch { context = null }
  return Promise.resolve()
}

export const isSoundShut = () => !context

// The open sound, or null while the phone still keeps it shut.
export async function readySound() {
  clearTimeout(rest)
  if (!context) return null
  if (context.state !== 'running') await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 250))])
  return context?.state === 'running' ? context : null
}

// After `wait` it uses nothing any more.
export function restSound(wait = 0) {
  clearTimeout(rest)
  rest = setTimeout(() => { if (context?.state === 'running') context.suspend().catch(() => {}) }, wait)
}

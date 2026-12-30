// Phones allow sound only when it is asked for during a touch, so the tap on the game room opens it for the gorilla.

let context = null

// Called inside the tap.
export function openSound() {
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

// The open sound, or null while the phone still keeps it shut.
export async function readySound() {
  if (!context) return null
  if (context.state !== 'running') await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 250))])
  return context?.state === 'running' ? context : null
}

export function closeSound(wait = 0) {
  const old = context
  context = null
  if (old) setTimeout(() => old.close().catch(() => {}), wait)
}

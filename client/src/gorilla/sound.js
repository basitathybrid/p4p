// Phones allow sound only after a touch, and only when it is asked for during that touch. The gorilla
// comes a few seconds after the sign-in tap, so the sound is opened with the tap and waits for him.

let context = null

// Called inside a touch, a click or a key press.
export function openSound() {
  try {
    if (!context || context.state === 'closed') {
      context = new (window.AudioContext || window.webkitAudioContext)()
      // Some iPhones open the sound only when something is played, so a silent moment is.
      const silent = context.createBufferSource()
      silent.buffer = context.createBuffer(1, 1, 22050)
      silent.connect(context.destination)
      silent.start(0)
    }
    if (context.state !== 'running') return context.resume().catch(() => {})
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

// While signing in every touch counts; on Home only while he is still to come.
export function watchSound(stillToCome) {
  const touched = () => {
    const path = window.location.pathname
    if (path === '/login' || path === '/customer/choose-room' || (path === '/customer' && stillToCome())) openSound()
  }
  for (const kind of ['touchend', 'click', 'keydown']) window.addEventListener(kind, touched, { capture: true, passive: true })
}

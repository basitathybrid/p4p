// Gets the gorilla's video ready and plays it over the page. Loaded only when it is his turn.

import big from '../assets/gorilla/king.mp4'
import small from '../assets/gorilla/king-phone.mp4'
import { gorilla, hitSound } from './engine.js'
import { sharpness, startPlace } from './rules.js'

const LOAD_MS = 4000

// The whole video first, so it never stops in the middle.
export async function prepare() {
  const response = await fetch(Math.min(window.innerWidth, window.innerHeight) < 600 ? small : big)
  if (!response.ok) throw new Error('The video did not load.')
  const url = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'video/mp4' }))
  const video = document.createElement('video')
  Object.assign(video, { playsInline: true, muted: true, preload: 'auto', src: url })
  video.setAttribute('playsinline', '')
  video.setAttribute('muted', '')
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve
    video.onerror = () => reject(new Error('The video cannot be played.'))
    setTimeout(resolve, LOAD_MS) // an iPhone may wait for play()
    video.load()
  })
  return { video, forget() { video.pause(); video.removeAttribute('src'); video.remove(); URL.revokeObjectURL(url) } }
}

// With sound where the browser allows it: only after the player touched the app. Else without.
async function startVideo(video) {
  if (navigator.userActivation?.hasBeenActive) {
    video.muted = false
    video.volume = .85
    try { await video.play(); return true } catch { video.muted = true }
  }
  await video.play()
  return false
}

function speaker() {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)()
    context.resume()
    const volume = context.createGain()
    const press = context.createDynamicsCompressor()
    volume.gain.value = .7
    volume.connect(press).connect(context.destination)
    return { ...hitSound(context, volume), close: () => setTimeout(() => context.close().catch(() => {}), 900) }
  } catch { return null }
}

// Plays him in `canvas`. Answers with a way to stop him; `onEnd` is told once, however it ends.
export async function play({ canvas, video, onEnd }) {
  const [W, H] = [window.innerWidth, window.innerHeight]
  const banner = startPlace(document.querySelector('.cm-banners.is-home .cm-banners-track')?.getBoundingClientRect(), W, H)
  // Everything is drawn beforehand; the video starts only when nothing else is left to do.
  let sound = null
  const run = gorilla({ canvas, video, W, H, banner, D: sharpness(W, H, window.devicePixelRatio), sound: { hit: (i) => sound?.hit(i) }, onEnd() { sound?.close(); onEnd() } })
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
  if (await startVideo(video)) sound = speaker()
  run.start()
  return run.stop
}

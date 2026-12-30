// Gets the gorilla's video and sound ready and plays him over the page. Loaded only when it is his turn.

import big from '../assets/gorilla/king.mp4'
import small from '../assets/gorilla/king-phone.mp4'
import howl from '../assets/gorilla/king-sound.mp4'
import { gorilla, hitSound } from './engine.js'
import { sharpness, startPlace } from './rules.js'
import { closeSound, openSound, readySound } from './sound.js'

const LOAD_MS = 4000

const file = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error('The file did not load.')
  return response.arrayBuffer()
}

// His voice, ready to be played by any sound that is open. Without it he still comes.
async function loadHowl() {
  try {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext
    const data = await file(howl)
    return await new Promise((resolve, reject) => { new Offline(2, 44100, 44100).decodeAudioData(data, resolve, reject)?.catch?.(reject) })
  } catch { return null }
}

// The whole video first, so it never stops in the middle.
export async function prepare() {
  const [data, voice] = await Promise.all([file(Math.min(window.innerWidth, window.innerHeight) < 600 ? small : big), loadHowl()])
  const url = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }))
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
  return { video, voice, forget() { video.pause(); video.removeAttribute('src'); video.remove(); URL.revokeObjectURL(url) } }
}

// His howl from where the video is now, and the hits on the glass.
function speaker(context, voice, from) {
  const volume = context.createGain()
  const press = context.createDynamicsCompressor()
  volume.gain.value = .9
  volume.connect(press).connect(context.destination)
  if (voice && from < voice.duration) {
    const source = context.createBufferSource()
    source.buffer = voice
    source.connect(volume)
    source.start(0, from)
  }
  return { ...hitSound(context, volume), quiet: () => volume.gain.setTargetAtTime(0, context.currentTime, .06) }
}

// Plays him in `canvas`, out of the place `from` (`goesBack`: and into it again). `onEnd` is told once, however it
// ends; `onSound` when he can be heard. Answers with ways to stop him and, inside a tap, to hear him.
export async function play({ canvas, video, voice, from, goesBack, onCovered, onBreak, isReady, onEnd, onSound }) {
  const [W, H] = [window.innerWidth, window.innerHeight]
  // Everything is drawn beforehand; the video starts only when nothing else is left to do.
  let sound = null
  let over = false
  const run = gorilla({
    canvas, video, W, H, goesBack, onCovered, onBreak, isReady,
    banner: startPlace(from, W, H),
    D: sharpness(W, H, window.devicePixelRatio),
    sound: { hit: (i) => sound?.hit(i) },
    onEnd() { over = true; sound?.quiet(); closeSound(900); onEnd() },
  })
  const context = await readySound()
  await video.play()
  run.start()
  const speak = (open) => {
    if (!open || sound || over) return
    sound = speaker(open, voice, video.currentTime)
    onSound?.()
  }
  speak(context)
  return { stop: run.stop, hear: () => openSound().then(readySound).then(speak) }
}

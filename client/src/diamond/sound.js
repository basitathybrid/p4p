// The sound of the show, made here instead of loaded: a rumble while he rises, deep hits, bells, and a
// brass chord when UNLOCKED lands. A phone opens the sound only after a touch: what is left of it then plays.
import { TIMES } from './times'

const noiseOf = (audio) => {
  const buffer = audio.createBuffer(1, audio.sampleRate * 1.5, audio.sampleRate), data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

// What the sounds are made of, into `audio` (any AudioContext); what comes before `from` seconds is left out.
export function instruments(audio, from = 0) {
  const out = audio.createDynamicsCompressor(), volume = audio.createGain(), noise = noiseOf(audio)
  volume.gain.value = .55
  volume.connect(out).connect(audio.destination)
  const at = (time) => audio.currentTime + time - from
  const swell = (time, up, peak, down) => {
    const gain = audio.createGain()
    gain.gain.setValueAtTime(.0001, at(time))
    gain.gain.exponentialRampToValueAtTime(peak, at(time) + up)
    gain.gain.exponentialRampToValueAtTime(.0001, at(time) + up + down)
    gain.connect(volume)
    return gain
  }
  const tone = (time, pitch, { type = 'sine', up = .005, peak = .3, down = 1, to = pitch, through } = {}) => {
    if (time < from) return
    const source = audio.createOscillator()
    source.type = type
    source.frequency.setValueAtTime(pitch, at(time))
    source.frequency.exponentialRampToValueAtTime(to, at(time) + Math.min(.5, down))
    const gain = swell(time, up, peak, down)
    if (through) source.connect(through).connect(gain); else source.connect(gain)
    source.start(at(time)); source.stop(at(time) + up + down + .05)
  }
  const air = (time, { up, peak, down, low, high }) => {
    if (time < from) return
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter()
    source.buffer = noise; source.loop = true
    filter.type = 'bandpass'; filter.Q.value = .8
    filter.frequency.setValueAtTime(low, at(time)); filter.frequency.exponentialRampToValueAtTime(high, at(time) + up + down)
    source.connect(filter).connect(swell(time, up, peak, down))
    source.start(at(time)); source.stop(at(time) + up + down + .05)
  }
  const hit = (time, strong) => {
    tone(time, 130, { to: 34, peak: .9 * strong, down: .9 })
    air(time, { up: .004, peak: .5 * strong, down: .35, low: 900, high: 120 })
  }
  const bells = (time, notes, step, peak) => notes.forEach((note, i) => { tone(time + i * step, note, { peak, down: 1.3 }); tone(time + i * step, note * 2.76, { peak: peak * .25, down: .5 }) })
  // A chord on brass.
  const brass = (time, notes, down, peak = .075) => {
    for (const note of notes) for (const side of [.997, 1.003]) {
      const soft = audio.createBiquadFilter()
      soft.type = 'lowpass'; soft.frequency.value = 1500
      tone(time, note * side, { type: 'sawtooth', up: .05, peak, down, through: soft })
    }
  }
  return { tone, air, hit, bells, brass, stop: () => out.disconnect() }
}

// Plays the show from `from` seconds in. Answers with a way to end it.
export function playShow(audio, from = 0, perks = 3) {
  const { tone, air, hit, bells, brass, stop } = instruments(audio, from)
  // He stands up; light grows in his hands; there is the crown, and he puts it on.
  air(TIMES.king + .1, { up: .9, peak: .24, down: .6, low: 70, high: 260 })
  tone(TIMES.king + .1, 48, { up: .8, peak: .4, down: .8, to: 62 })
  air(TIMES.catch - .75, { up: .7, peak: .32, down: .08, low: 500, high: 5200 })
  hit(TIMES.catch, .85)
  bells(TIMES.catch + .04, [1318.5, 1760, 2637], .06, .1)
  hit(TIMES.crowned, .7)
  bells(TIMES.crowned + .05, [1046.5, 1568, 2093, 3136], .07, .1)
  hit(TIMES.diamond, .75)
  hit(TIMES.unlocked, 1)
  brass(TIMES.unlocked, [130.8, 196, 261.6, 329.6, 392, 523.3], 2.1)
  bells(TIMES.unlocked + .12, [1568, 2093, 2637, 3136], .08, .08)
  for (let i = 0; i < perks; i++) bells(TIMES.perks + i * TIMES.perkStep, [[1046.5, 1568], [1174.7, 1760], [1318.5, 2093]][i % 3], .06, .1)
  bells(TIMES.button, [1046.5, 1318.5, 1568, 2093, 2637], .06, .06)
  return stop
}

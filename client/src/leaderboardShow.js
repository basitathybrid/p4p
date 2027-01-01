// When each part of the leaderboard comes in, in seconds: the styles and the sound follow the same times.
import { instruments } from './diamond/sound'

export const TIMES = { board: .35, third: .95, second: 1.35, first: 1.8, crown: 2.4, rows: 2.55, rowStep: .07 }
// Another tab: the same, without the entrance.
export const AGAIN = { board: 0, third: .1, second: .22, first: .36, crown: .66, rows: .3, rowStep: .04 }

export function playBoard(audio, { times, from = 0, rows, entrance }) {
  const { tone, air, hit, bells, brass, stop } = instruments(audio, from)
  if (entrance) {
    // Light sweeps over the page and the board lands.
    air(0, { up: .38, peak: .34, down: .3, low: 300, high: 5200 })
    tone(0, 110, { up: .35, peak: .25, down: .4, to: 330 })
    hit(times.board + .2, .45)
  }
  // The places come up one after another, each one higher.
  const loud = entrance ? 1 : .45
  const place = (time, note, strong) => { hit(time + .12, strong * loud); bells(time + .14, [note, note * 1.5], .05, .09 * loud) }
  place(times.third, 783.99, .5)
  place(times.second, 880, .6)
  place(times.first, 1046.5, .85)
  if (entrance) brass(times.first + .12, [130.8, 196, 261.6, 329.6, 392], 1.6, .06)
  bells(times.crown + .1, [1568, 2093, 2637, 3136], .06, .08 * loud)
  for (let i = 0; i < rows; i++) tone(times.rows + i * times.rowStep, 620 + i * 45, { type: 'triangle', peak: .07 * loud, down: .09 })
  return stop
}

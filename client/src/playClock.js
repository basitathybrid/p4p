// How long a mini game is played, for the grandmaster's numbers (server/miniGameNumbers.js): while a game
// is running and on the screen, the server hears it every 30 seconds, and once more when it is over.
// Nothing here touches points, and a beat that gets lost is simply not counted.
export const BEAT_MS = 30000

export function playClock({ beat, visible = () => !document.hidden, every = (work) => { const timer = setInterval(work, BEAT_MS); return () => clearInterval(timer) } }) {
  let current = null
  const say = (play, leaving = false) => { if (play.id) Promise.resolve(beat(play.id, leaving)).catch(() => {}) }
  function stop(leaving = false) {
    const play = current
    current = null
    if (!play) return
    play.over = true
    play.still?.()
    if (visible()) say(play, leaving)
  }
  return {
    // `asking` is the question to the server that starts the game; its answer has the number of this play.
    async start(asking) {
      stop()
      const play = { id: null, over: false }
      current = play
      const answer = await asking
      play.id = answer.play || null
      if (play.over) say(play)
      else if (play.id) play.still = every(() => { if (visible()) say(play) })
      return answer
    },
    stop,
  }
}

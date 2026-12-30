// The points of a free game: what the game reports goes to the server one after the other, and what
// the server answers becomes the text inside the game. The server decides what counts (server/miniGames.js).
const number = (value) => Number(value || 0).toLocaleString('en-US')
export const pointsText = (points) => `${number(points)} ${Number(points) === 1 ? 'point' : 'points'}`

const PRACTICE = 'These points are for practice only.'

// Before a run. `week` is null when the games give no points in this game room.
export function menuNote(week) {
  if (!week) return PRACTICE
  return week.message || `1 point = 1 Play4Perks point · ${number(week.left)} more to fill your meter`
}

// After a run that has reported everything.
export function resultNote({ points, given, week }) {
  if (!week) return PRACTICE
  const added = given ? `+${pointsText(given)} in your meter.` : points ? '' : 'No points this time.'
  return [added, week.message || `Win ${number(week.left)} more by Sunday night to claim them all.`].filter(Boolean).join(' ')
}

const REPORT_MS = 4000
const TRIES = 3

// `start()` and `report(id, { points, ended }, leaving)` ask the server; `show({ menu?, result? })` writes in the
// game; `onWeek` gets the newest standing. `wait` is there for the tests.
export function gamePoints({ start, report, show, onWeek = () => {}, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  let current = null
  let queue = Promise.resolve()
  const inTurn = (work) => { queue = queue.then(work, work); return queue }

  // Tries again when there was no answer at all; what the server refused stays refused.
  async function ask(work) {
    for (let left = TRIES - 1; ; left -= 1) {
      try { return await work() } catch (problem) {
        if (problem.status || !left) throw problem
        await wait(1500)
      }
    }
  }

  async function begin(run) {
    if (run.asked) return
    const answer = await ask(start)
    Object.assign(run, { asked: true, id: answer.run, week: answer.week })
    onWeek(answer.week)
  }

  async function send(run, ended) {
    try {
      await begin(run)
      // Nothing new to say, or the points of this run do not count.
      if (run.id && (ended || run.points > run.sent)) {
        const points = run.points
        const answer = await ask(() => report(run.id, { points, ended }))
        Object.assign(run, { sent: points, given: answer.runPoints, week: answer.week, closed: ended })
        onWeek(answer.week)
      }
      if (ended && run === current) show({ result: resultNote(run), menu: menuNote(run.week) })
    } catch (problem) {
      if (ended && run === current) show({ result: problem.status ? problem.message : 'Your points could not be saved. Please check your internet.' })
    }
  }

  return {
    start() {
      const run = { points: 0, sent: 0, given: 0, week: null, id: null, asked: false, closed: false, over: false, waiting: false }
      current = run
      show({ result: '' })
      return inTurn(() => begin(run).catch(() => {}))
    },
    points(points) {
      const run = current
      if (!run || run.over) return
      run.points = Math.max(run.points, points)
      if (run.waiting) return
      run.waiting = true
      wait(REPORT_MS).then(() => { run.waiting = false; if (!run.over) inTurn(() => send(run, false)) })
    },
    end(points) {
      const run = current
      if (!run || run.over) return undefined
      run.points = Math.max(run.points, points)
      run.over = true
      show({ result: 'Adding your points…' })
      return inTurn(() => send(run, true))
    },
    // The player leaves in the middle of a run: what they have so far still counts.
    leave() {
      const run = current
      current = null
      if (run?.id && !run.closed) report(run.id, { points: run.points, ended: true }, true).catch(() => {})
    },
  }
}

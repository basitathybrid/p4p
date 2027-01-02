import { menuNote, resultNote } from './gamePoints.js'

const WAITS_MS = [1500, 4000, 8000]

// A free game of levels (Perk Pop): it asks for a level, the server deals the board; a won level's moves go
// to the server, which plays them again and gives the point (server/miniGames.js). Ring Queenz works the same, with a rival for a level; Stella's Magic Rose and Candy Cartel too, with one prize a day. Every question gets an answer.
export function levelGame({ levels, start, report, onWeek = () => {}, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const failed = (type) => (problem) => ({
    message: problem.status ? problem.message : `${type === 'won' ? 'Your point could not be saved.' : 'We could not reach Play4Perks, so this round gives no point.'} Please check your internet.`,
  })
  // A won level is not lost to a bad connection: without an answer it is sent again. The server gives its
  // point once and says so again. What the server refused stays refused.
  async function send(run, body) {
    for (const ms of WAITS_MS) {
      try { return await report(run, body) } catch (problem) {
        if (problem.status && problem.status < 500) throw problem
        await wait(ms)
      }
    }
    return report(run, body)
  }
  const work = {
    // A game with one prize a day also hears here when nothing can be won now.
    async levels() {
      const now = await levels()
      return 'done' in now && !now.done && !(now.week?.left > 0) ? { ...now, message: menuNote(now.week) } : now
    },
    async level({ level }) {
      const { run, seed, levels: won, week, done = false } = await start(level)
      onWeek(week)
      // Without a run nothing can be won now: say why, unless this level gave its point already.
      return { run, seed, levels: won, ...(done && { done }), message: run || done || won.includes(level) ? '' : menuNote(week) }
    },
    async won({ run, moves }) {
      const { runPoints: added, levels: won, week } = await send(run, { moves, ended: true })
      onWeek(week)
      return { added, levels: won, message: resultNote({ points: added, given: added, week }) }
    },
  }
  return async (detail) => detail.reply(await work[detail.type](detail).catch(failed(detail.type)))
}

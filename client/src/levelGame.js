import { menuNote, resultNote } from './gamePoints.js'

// A free game of levels (Perk Pop): it asks for a level, the server deals the board; a won level's moves go
// to the server, which plays them again and gives the point (server/miniGames.js). Every question gets an answer.
export function levelGame({ levels, start, report, onWeek = () => {} }) {
  const failed = (problem) => ({ message: problem.status ? problem.message : 'Your points could not be saved. Please check your internet.' })
  const work = {
    levels,
    async level({ level }) {
      const { run, seed, levels: won, week } = await start(level)
      onWeek(week)
      // Without a run nothing can be won now: say why, unless this level gave its point already.
      return { run, seed, levels: won, message: run || won.includes(level) ? '' : menuNote(week) }
    },
    async won({ run, moves }) {
      const { added, levels: won, week } = await report(run, { moves, ended: true })
      onWeek(week)
      return { added, levels: won, message: resultNote({ points: added, given: added, week }) }
    },
  }
  return async (detail) => detail.reply(await work[detail.type](detail).catch(failed))
}

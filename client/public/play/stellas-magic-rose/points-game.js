// The game for Play4Perks points, inside the app: it answers like localGame() in local.js (../shared/daily-game.js).
import * as rules from './rules.js'
import * as run from './run.js'
import {dailyGame} from '../shared/daily-game.js'

export const pointsGame=(inApp)=>dailyGame({key:'p4p.stella.run',rules,run,...inApp})

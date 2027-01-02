// The game for Play4Perks points, and the one for practice (../shared/daily-game.js).
import * as rules from './rules.js'
import * as run from './run.js'
import {dailyGame,practiceGame} from '../shared/daily-game.js'

export const pointsGame=(inApp)=>dailyGame({key:'p4p.candy.run',rules,run,...inApp})
export const freeGame=(here)=>practiceGame({key:'p4p.candy.v1',rules,...here})

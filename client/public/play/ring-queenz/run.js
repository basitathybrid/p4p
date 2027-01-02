// A fight for Play4Perks points. The rival's moves, and who begins, follow from the number the server gave (`seed`).
// The page keeps the player's own moves: 0 to 13, and HINT when the hint was asked. The server fights the same fight
// again (server/games/ringEngine.js is made from this file and rules.js) and gives the points when it is really won.
import {RANKS, blank, advance, legal, think} from './rules.js'
export const HINT=14
export function dice(seed){
  let a=seed>>>0
  return ()=>{
    a=a+0x6D2B79F5>>>0
    let t=Math.imul(a^a>>>15,1|a)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}
// A fight of one seed and rank. Each step answers the bout, and `cpu`, the rival's move after it.
export function fight(seed,rank){
  const random=dice(seed)
  let bout=blank(),hinted=false
  const answer=()=>{
    const cpu=think(bout,rank,2,random)
    bout=advance(bout,cpu,2)
    return cpu
  }
  const opening=random()<.5?answer():null
  return {
    opening,
    bout:()=>bout,
    hinted:()=>hinted,
    // null when it breaks a rule.
    step(move){
      if(bout.result)return null
      if(move===HINT){
        if(hinted)return null
        hinted=true
        return {bout,hint:think(bout,8,1,random),cpu:null}
      }
      if(!legal(bout,move,1))return null
      bout=advance(bout,move,1)
      return {cpu:bout.result?null:answer(),bout}
    }
  }
}
export function won(seed,rank,moves){
  if(!Number.isInteger(rank)||rank<1||rank>RANKS)return false
  const game=fight(seed,rank)
  for(const move of moves)if(!game.step(move))return false
  return game.bout().result===1
}

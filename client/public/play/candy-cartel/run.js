// A run for Play4Perks points. Its luck follows from the number the server gave (`seed`), and the page keeps
// one letter for every spin: the bet and the power. The server plays the letters again (server/games/candyEngine.js
// is made from this file and rules.js) and gives the points when they really end at 400.
import {BETS, fresh, play} from './rules.js'
export const STAKES=[0,...BETS], GIFTS=[null,'boost','shield']
export const letter=(bet,power)=>String.fromCharCode(97+STAKES.indexOf(bet)*3+GIFTS.indexOf(power))
export function dice(seed){
  let a=seed>>>0
  return ()=>{
    a=a+0x6D2B79F5>>>0
    let t=Math.imul(a^a>>>15,1|a)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}
// The board after these spins and the dice for the next one; null when they break a rule.
export function replay(seed,moves){
  const random=dice(seed)
  let state=fresh()
  for(const move of moves){
    const n=move.charCodeAt(0)-97
    if(!(n>=0&&n<STAKES.length*GIFTS.length)||state.end)return null
    try{state=play({...state,ready:0},STAKES[Math.floor(n/3)],GIFTS[n%3],1,random)}catch{return null}
  }
  return {state,random}
}

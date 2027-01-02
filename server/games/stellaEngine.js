// Made by build-engines.js from client/public/play/stellas-magic-rose/rules.js and run.js. Do not change it here.
'use strict';
// Shared between the signed-in game and the isolated practice board.
const BETS=[1,2,5,10,20,50], CAP=500, UNLOCK=100, DAY=86400000, SPIN_MS=4480
const STARTER_MULT=2
const POWERS=[125,250,375]
const PAYS={3:2,4:3,5:6}
const BOTTLE=6, WILD=7, ROSE=4, JACKPOT=10
const INITIAL=[0,2,3,1,1,4,2,3,3,5,0,2,2,1,3,5,5,3,4,0]
function fresh(){
  return {balance:0,paid:false,high:0,spins:0,total:0,end:0,fire:0,power:false,cells:INITIAL,
    last:null,history:[],ready:0,round:1}
}
function expire(s,now){
  if(!s.end || s.end>now) return s
  return {...fresh(),round:s.round+1,total:s.total,history:s.history}
}
function lines(cells){
  // One longest run per row. A wild can only stand in for a normal symbol.
  let runs=[]
  for(let row=0;row<4;row++){
    let best=null
    for(let start=0;start<=2;start++){
      let kind=-1,ids=[]
      for(let x=start;x<5;x++){
        const i=x*4+row, v=cells[i]
        if(v===WILD&&kind===BOTTLE)break
        if(v!==WILD){
          if(kind!==-1&&kind!==v)break
          if(v===BOTTLE&&ids.length&&kind===-1)break
          kind=v
        }
        ids.push(i)
      }
      if(ids.length>=3&&(!best||ids.length>best.ids.length))best={ids,kind,mult:kind===BOTTLE?JACKPOT:PAYS[ids.length]}
    }
    if(best)runs.push(best)
  }
  return runs
}
function deal(s,power,random=Math.random){
  const wild=s.fire===5||power==='gaze'
  // Starter boards use a rotating cast of three symbols plus the rose.
  // Once unlocked, even a sub-100 balance stays on the regular reels.
  const pool=[0,1,2,3,4,5]
  if(!s.paid){
    const choices=[0,1,2,3,5]
    pool.length=0
    pool.push(ROSE)
    while(pool.length<4)pool.push(choices.splice(Math.floor(random()*choices.length),1)[0])
  }
  const cells=Array.from({length:20},()=>pool[Math.floor(random()*pool.length)])
  if(wild)cells.fill(WILD,8,12)
  // Only the introductory fifth spin of a run is scripted.
  if(s.spins===4||random()<1/42){
    const first=Math.floor(random()*3)*4+Math.floor(random()*4)
    cells[first]=cells[first+4]=cells[first+8]=BOTTLE
  }
  return cells
}
function settle(s,bet,power,cells,now){
  const wins=lines(cells)
  const jackpot=wins.some(x=>x.kind===BOTTLE)
  const factor=(s.paid?bet:STARTER_MULT)*(power==='strike'?3:1)
  const raw=wins.reduce((m,r)=>m+r.mult*factor,0)
  const win=Math.min(CAP-s.balance+bet,raw)
  const balance=s.balance-bet+win
  const high=Math.max(s.high,balance)
  const bust=balance===0&&s.paid
  const complete=balance===CAP
  const record={before:s.balance,bet,raw,win,balance,jackpot,at:now,round:s.round,spin:s.spins+1}
  const last={...record,runs:wins.map(({ids,mult})=>({ids,amount:mult*factor})),hits:wins.flatMap(x=>x.ids),power,bust,unlocked:!s.paid&&balance>=UNLOCK,
      wild:s.fire===5||power==='gaze'}
  const next={...s,cells,balance,high,paid:s.paid||balance>=UNLOCK,spins:s.spins+1,
    total:s.total+(complete?CAP:0),end:complete?now+DAY:0,
    power:!complete&&POWERS.some(v=>v>s.high&&v<=high),
    fire:Math.min(5,(s.fire===5?0:s.fire)+cells.filter(v=>v===ROSE).length)}
  const result=bust?{...fresh(),total:s.total,round:s.round+1,cells}:next
  return {...result,ready:now+SPIN_MS,last,history:[record,...s.history].slice(0,12)}
}
function play(s,bet,power,now,random=Math.random){
  if(s.end||s.ready>now)throw Error('locked')
  if(s.paid?(!BETS.includes(bet)||bet>s.balance):bet!==0)throw Error('bet')
  if(s.power?!['gaze','strike'].includes(power):power!==null)throw Error('power')
  return settle(s,bet,power,deal(s,power,random),now)
}
// A run for Play4Perks points. Its luck follows from the number the server gave (`seed`), and the page keeps
// one letter for every spin: the bet and the power. The server plays the letters again (server/games/stellaEngine.js
// is made from this file and rules.js) and gives the points when they really end at 500.
const STAKES=[0,...BETS], GIFTS=[null,'gaze','strike']
const letter=(bet,power)=>String.fromCharCode(97+STAKES.indexOf(bet)*3+GIFTS.indexOf(power))
function dice(seed){
  let a=seed>>>0
  return ()=>{
    a=a+0x6D2B79F5>>>0
    let t=Math.imul(a^a>>>15,1|a)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}
// The board after these spins and the dice for the next one; null when they break a rule.
function replay(seed,moves){
  const random=dice(seed)
  let state=fresh()
  for(const move of moves){
    const n=move.charCodeAt(0)-97
    if(!(n>=0&&n<STAKES.length*GIFTS.length)||state.end)return null
    try{state=play({...state,ready:0},STAKES[Math.floor(n/3)],GIFTS[n%3],1,random)}catch{return null}
  }
  return {state,random}
}
module.exports = { BETS, CAP, UNLOCK, DAY, SPIN_MS, STARTER_MULT, POWERS, PAYS, BOTTLE, WILD, ROSE, JACKPOT, INITIAL, fresh, expire, lines, deal, settle, play, STAKES, GIFTS, letter, dice, replay };

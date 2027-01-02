// Made by build-engines.js from client/public/play/candy-cartel/rules.js and run.js. Do not change it here.
'use strict';
// The rules of Candy Cartel, the package's own (v4). Also played on the server: after a change here run
// node server/games/build-engines.js.
const BETS=[1,2,5,10,20,50], CAP=400, UNLOCK=100, DAY=86400000, SPIN_MS=4480
const POWERS=[125,225,325]
const PAYS={3:2,4:3,5:6}
const GUMBALL=6, WILD=9, JACKPOT=10
const CARDS=9, CARD_CHANCE=.08
const FIRST_BOARD=[0,1,2,3,4,5,3,6,7,0,2,0,4,5,1,3,4,1,0,2,4,5,3,2,0,1,2,0,4,5]
const CANDIES=[0,1,2,3,4,5,7,8]
// How many kinds of candy are on the reels for a bet, and one in how many spins holds a jackpot.
const reels=bet=>bet===0?{size:4,chance:40}:bet===20?{size:7,chance:96}:bet===50?{size:8,chance:150}:{size:6,chance:48}
const cardPoints=card=>card?card.points+card.bonus:0
function fresh(){
  return {balance:0,paid:false,high:0,spins:0,total:0,end:0,fire:0,power:false,cards:[],cells:[...FIRST_BOARD],last:null,history:[],ready:0,round:1}
}
// The next round, once the waiting time after a finished one is over.
function expire(state,now){
  return !state.end||state.end>now?state:{...fresh(),round:state.round+1,total:state.total,history:state.history}
}
// The longest match of each row. A wild can be any candy, but not a gumball machine.
function lines(cells){
  const found=[]
  for(let row=0;row<cells.length;row+=5){
    let best=null
    for(let start=0;start<=2;start++){
      const from=row+start
      let kind=-1,at=from
      for(;at<row+5;at++){
        const cell=cells[at]
        if(cell===WILD){if(kind===GUMBALL)break}
        else{
          if((kind!==-1&&kind!==cell)||(cell===GUMBALL&&kind===-1&&at>from))break
          kind=cell
        }
      }
      const length=at-from
      if(kind!==-1&&length>=3&&(!best||best.ids.length<length)){
        best={kind,ids:Array.from({length},(_,i)=>from+i),mult:kind===GUMBALL?JACKPOT:PAYS[length]}
      }
    }
    if(best)found.push(best)
  }
  return found
}
function deal(state,bet,random){
  const {size,chance}=reels(bet),pick=n=>Math.floor(random()*n)
  const kinds=CANDIES.slice(0,bet?size:6)
  if(!bet)while(kinds.length>size)kinds.splice(pick(kinds.length),1)
  const cells=Array.from({length:30},()=>kinds[pick(size)])
  if(state.fire===5)for(let row=0;row<6;row++)cells[row*5+2]=WILD
  if((!state.paid&&state.spins===4)||pick(chance)===0){
    const at=5*pick(6)+pick(3)
    cells.fill(GUMBALL,at,at+3)
  }
  return cells
}
const drawCard=random=>random()<CARD_CHANCE?Math.floor(random()*CARDS):null
// A new card is 5 points, one more of the same 2; the ninth fills the balance.
function addCard(cards,id,room,won){
  if(id===null)return {cards,card:null}
  const isNew=!cards.includes(id),all=isNew?[...cards,id]:cards
  const complete=isNew&&all.length===CARDS,points=Math.min(isNew?5:2,room)
  return {cards:all,card:{id,isNew,points,bonus:complete?Math.max(0,room-won-points):0,complete}}
}
// One spin. `random` gives all its luck, `now` only the time.
function play(state,bet,power,now,random){
  if(state.end||state.ready>now)throw Error('locked')
  if(state.paid?!BETS.includes(bet)||bet>state.balance:bet!==0)throw Error('bet')
  if(state.power?!['boost','shield'].includes(power):power!==null)throw Error('power')
  const cells=deal(state,bet,random),drawn=drawCard(random)
  const runs=lines(cells),each=(state.paid?bet:2)*(power==='boost'?3:1)
  const refund=power==='shield'&&!runs.length?bet:0
  const won=runs.reduce((sum,run)=>sum+run.mult*each,0)+refund
  const room=CAP-state.balance+bet
  const {cards,card}=addCard(state.cards||[],drawn,room-refund,won-refund)
  const raw=won+cardPoints(card),win=Math.min(room,raw)
  const balance=state.balance-bet+win,high=Math.max(state.high,balance)
  const bust=state.paid&&balance===0,full=balance===CAP
  const record={before:state.balance,bet,raw,win,balance,jackpot:runs.some(run=>run.kind===GUMBALL),card,refund,at:now,round:state.round,spin:state.spins+1}
  let left=win-refund-cardPoints(card)
  const paidRuns=runs.map(({ids,kind,mult})=>{
    const amount=Math.min(left,mult*each)
    left-=amount
    return {ids,kind,amount}
  })
  const last={...record,runs:paidRuns,hits:paidRuns.flatMap(run=>run.ids),power,bust,unlocked:!state.paid&&balance>=UNLOCK,wild:state.fire===5}
  const next=bust?{...fresh(),round:state.round+1,total:state.total}:{
    ...state,balance,high,spins:state.spins+1,paid:state.paid||balance>=UNLOCK,total:state.total+(full?CAP:0),end:full?now+DAY:0,
    power:!full&&POWERS.some(mark=>mark>state.high&&mark<=high),fire:state.fire===5?0:state.fire+1
  }
  return {...next,cards,ready:now+SPIN_MS,cells,last,history:[record,...state.history].slice(0,12)}
}
// A run for Play4Perks points. Its luck follows from the number the server gave (`seed`), and the page keeps
// one letter for every spin: the bet and the power. The server plays the letters again (server/games/candyEngine.js
// is made from this file and rules.js) and gives the points when they really end at 400.
const STAKES=[0,...BETS], GIFTS=[null,'boost','shield']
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
module.exports = { BETS, CAP, UNLOCK, DAY, SPIN_MS, POWERS, PAYS, GUMBALL, WILD, JACKPOT, CARDS, CARD_CHANCE, cardPoints, fresh, expire, lines, play, STAKES, GIFTS, letter, dice, replay };

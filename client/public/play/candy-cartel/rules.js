// The rules of Candy Cartel, the package's own (v4). Also played on the server: after a change here run
// node server/games/build-engines.js.
export const BETS=[1,2,5,10,20,50], CAP=400, UNLOCK=100, DAY=86400000, SPIN_MS=4480
export const POWERS=[125,225,325]
export const PAYS={3:2,4:3,5:6}
export const GUMBALL=6, WILD=9, JACKPOT=10
export const CARDS=9, CARD_CHANCE=.08
const FIRST_BOARD=[0,1,2,3,4,5,3,6,7,0,2,0,4,5,1,3,4,1,0,2,4,5,3,2,0,1,2,0,4,5]
const CANDIES=[0,1,2,3,4,5,7,8]
// How many kinds of candy are on the reels for a bet, and one in how many spins holds a jackpot.
const reels=bet=>bet===0?{size:4,chance:40}:bet===20?{size:7,chance:96}:bet===50?{size:8,chance:150}:{size:6,chance:48}
export const cardPoints=card=>card?card.points+card.bonus:0
export function fresh(){
  return {balance:0,paid:false,high:0,spins:0,total:0,end:0,fire:0,power:false,cards:[],cells:[...FIRST_BOARD],last:null,history:[],ready:0,round:1}
}
// The next round, once the waiting time after a finished one is over.
export function expire(state,now){
  return !state.end||state.end>now?state:{...fresh(),round:state.round+1,total:state.total,history:state.history}
}
// The longest match of each row. A wild can be any candy, but not a gumball machine.
export function lines(cells){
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
export function play(state,bet,power,now,random){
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

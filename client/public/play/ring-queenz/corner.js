// The player's corner: the fights, what was won, and the record on this device. In the app every fight begins at the
// server, which gives its luck and fights it again before it gives the points: each of the ten rivals once a week.
// Opened outside the app, and when nothing can be won, the fights are for practice.
import {RANKS, blank} from './rules.js'
import {HINT, fight} from './run.js'

const KEY='p4p.ring.v1', FIGHTERS=8
export const PRIZE=10
const app=globalThis.P4PPoints?.inApp?globalThis.P4PPoints:null
const newcomer=()=>({streak:0,best:0,wins:0,losses:0,draws:0,stats:Array(FIGHTERS).fill(0),history:[],beaten:[]})
let record=newcomer(),beaten=[],version=0,bout=null,game=null,run=null,moves=[],note='',menu='',saving=null
try{
  const kept=JSON.parse(localStorage.getItem(KEY))
  if(Number.isSafeInteger(kept?.wins)&&kept.stats?.length===FIGHTERS&&Array.isArray(kept.history)&&Array.isArray(kept.beaten))record={...newcomer(),...kept}
}catch{}
globalThis.addEventListener?.('p4p:note',({detail})=>{if(detail.menu){menu=detail.menu.replace('1 point = 1 Play4Perks point · ','');tell()}})
let tell=()=>{}
const state=()=>({...record,beaten:app?beaten:record.beaten,bout})
const answer=more=>({state:state(),version,...more})

// The fight is over: the record, and a won one goes to the server.
function finish(){
  const {result,hero,rank,finish:how}=bout,won=result===1,streak=won?record.streak+1:0
  record={...record,streak,best:Math.max(streak,record.best),wins:record.wins+(won?1:0),losses:record.losses+(result===2?1:0),draws:record.draws+(result===3?1:0),
    stats:record.stats.map((n,i)=>n+(won&&i===hero?1:0)),history:[{hero,rank,result,finish:how},...record.history].slice(0,8),
    beaten:won&&!app&&!record.beaten.includes(rank)?[...record.beaten,rank]:record.beaten}
  try{localStorage.setItem(KEY,JSON.stringify(record))}catch{}
  if(won&&run)send()
  else app?.over()
}
function send(){
  const [id,made]=[run,[...moves]]
  saving=app.won(id,made).then(reply=>{
    if(reply.levels)beaten=reply.levels
    return reply
  })
}
export const corner={
  inApp:Boolean(app),
  menu:()=>menu,
  onMenu:listen=>{tell=listen;return()=>{tell=()=>{}}},
  note:()=>note,
  // The next rival: the first one not beaten yet.
  next:list=>{for(let rank=1;rank<=RANKS;rank++)if(!list.includes(rank))return rank;return RANKS},
  // What became of the points of the fight just won: a promise of {added,message}, or null.
  saved:()=>saving,
  again(){send();return saving},
  state,
  async ask({action,version:seen,m,hero,rival,rank}){
    if(action==='open'){
      if(app){
        const now=await app.levels()
        if(now.levels)beaten=now.levels
      }
      return answer()
    }
    if(seen!==version)return answer({error:'sync'})
    if(action==='start'){
      const reply=app?await app.level(rank):{}
      if(reply.levels)beaten=reply.levels
      run=reply.run||null;note=reply.message||'';moves=[];saving=null
      game=fight(run?reply.seed:Math.floor(Math.random()*4294967296),rank)
      bout={...game.bout(),hero,rival,rank,hint:null,advised:false}
      version++
      return answer({cpu:game.opening})
    }
    if(!bout||bout.result)return answer({error:'finished'})
    version++
    if(action==='forfeit'){
      bout={...bout,result:2,finish:'Forfeit'}
      finish()
      return answer()
    }
    const step=game.step(action==='hint'?HINT:m)
    if(!step)return answer({error:'move'})
    moves.push(action==='hint'?HINT:m)
    bout={...bout,...step.bout,hint:step.hint??null,advised:game.hinted()}
    if(bout.result)finish()
    return answer({cpu:step.cpu??null})
  },
}
export {blank}

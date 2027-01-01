import {CAP,UNLOCK,BETS,DAY,SPIN_MS} from './rules.js'
import {newPlayer,turn,validAction} from './turn.js'

// Local saves are never sent to the signed-in store. Check all values the
// interface consumes before using a saved record, including history rows.
const uint=(value,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&value>=0&&value<=max
const flag=value=>typeof value==='boolean'
function record(r){
  return r&&uint(r.before,CAP)&&(r.bet===0||BETS.includes(r.bet))&&r.bet<=r.before&&
    uint(r.win,CAP)&&uint(r.balance,CAP)&&r.before-r.bet+r.win===r.balance&&
    uint(r.raw)&&r.raw>=r.win&&flag(r.jackpot)&&uint(r.at)&&uint(r.round)&&uint(r.spin)
}
export function isLocalSave(value,now){
  const s=value?.state,r=s?.last
  return !!(s&&uint(value.version)&&uint(s.balance,CAP)&&flag(s.paid)&&
    uint(s.high,CAP)&&s.high>=s.balance&&s.paid===(s.high>=UNLOCK)&&
    uint(s.spins)&&uint(s.total)&&s.total%CAP===0&&uint(s.end,now+DAY+60000)&&
    !!s.end===(s.balance===CAP)&&uint(s.round)&&uint(s.fire,5)&&flag(s.power)&&
    uint(s.ready,now+SPIN_MS+60000)&&Array.isArray(s.cells)&&s.cells.length===20&&
    s.cells.every(c=>uint(c,7))&&Array.isArray(s.history)&&s.history.length<=12&&s.history.every(record)&&
    (r===null||(record(r)&&r.balance===s.balance&&Array.isArray(r.hits)&&
      r.hits.every(i=>uint(i,19))&&flag(r.bust)&&flag(r.unlocked))))
}

export function localGame({key,storage,locks,clock=Date.now,random=Math.random}){
  let memory=newPlayer(),persistent=!!storage
  function step(input){
    if(!validAction(input))return {status:400,error:'action'}
    const now=clock()
    let saved=false
    if(persistent){
      try{
        const raw=storage.getItem(key)
        if(raw){
          const snapshot=JSON.parse(raw)
          if(isLocalSave(snapshot,now)){
            memory=snapshot
            saved=true
          }else persistent=false
        }else memory=newPlayer()
      }catch{persistent=false}
    }
    const result=turn(memory,input,now,random)
    const changed=memory.version!==result.version
    memory={state:result.state,version:result.version}
    if(persistent&&(changed||!saved)){
      try{storage.setItem(key,JSON.stringify(memory))}catch{persistent=false}
    }
    return {...result,now,persistent}
  }
  return async input=>{
    if(locks&&persistent){
      let entered=false
      try{return await locks.request(key,()=>{entered=true;return step(input)})}
      catch(e){if(entered)throw e}
    }
    return step(input)
  }
}

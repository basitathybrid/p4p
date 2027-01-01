import {expire, fresh, play} from './rules.js'

export const newPlayer=()=>({version:0,state:fresh()})
export const validAction=input=>input!==null&&typeof input==='object'&&!Array.isArray(input)
  &&['open','spin'].includes(input.action)

// Both stores use this transition. An unchanged revision is read-only.
export function turn(current,input,now,random){
  const state=expire(current.state,now)
  const next=state=>({version:current.version+1,state})
  const reject=(error,snapshot=current)=>({...snapshot,status:409,error})
  if(state!==current.state){
    const reset=next(state)
    return input.action==='spin'?reject('sync',reset):reset
  }
  if(input.action==='open')return current
  if(input.version!==current.version)return reject('sync')
  try{
    return next(play(state,input.bet,input.power,now,random))
  }catch(e){
    if(['locked','bet','power'].includes(e.message))return reject(e.message)
    throw e
  }
}

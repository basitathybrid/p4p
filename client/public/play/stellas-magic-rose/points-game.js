// The game for Play4Perks points, inside the app: one prize a day. It answers like localGame() in local.js,
// but the luck comes from the server and a finished run is sent there (run.js, ../points.js).
import {CAP,fresh,play} from './rules.js'
import {dice,letter,replay} from './run.js'

const KEY='p4p.stella.run'
// Without a way to win points now: { message }, why. Otherwise { step, prize, done(), saved(), again() }.
export async function pointsGame({app,storage,clock=Date.now}){
  const read=()=>{try{return JSON.parse(storage.getItem(KEY))}catch{return null}}
  const write=value=>{try{storage.setItem(KEY,JSON.stringify(value))}catch{}}
  let day,opens,state,random,run,moves,version=0,started,result
  async function load(){
    const answer=await app.levels()
    if(answer.opensIn===undefined||answer.message)return answer.message||'No answer from Play4Perks.'
    day=answer;opens=clock()+day.opensIn+2000
    state=fresh();random=null;run=null;moves='';started=false;result=null;version++
    if(day.done)state={...state,balance:CAP,high:CAP,paid:true,end:opens}
    const kept=day.run&&read()
    if(kept?.run===day.run&&typeof kept.moves==='string'){
      const game=replay(day.seed,kept.moves)
      if(game){
        run=day.run;moves=kept.moves;random=game.random;state={...game.state,ready:0}
        if(state.end){state.end=opens;finish()}
      }
    }
    return ''
  }
  function finish(){
    result=app.won(run,moves).then(answer=>{if(answer.added)day.done=true;return answer})
  }
  const now=()=>({state,version,persistent:true})
  async function step({action,version:seen,bet,power}){
    if(state.end&&clock()>=state.end){
      const problem=await load()
      if(problem)throw Error(problem)
      if(action==='spin')return {...now(),error:'sync'}
    }
    if(action==='open')return now()
    if(seen!==version||state.end)return {...now(),error:'sync'}
    if(!started){
      const answer=await app.level()
      if(!answer.run){
        if(!answer.done)return {practice:true,message:answer.message}
        await load()
        return {...now(),error:'sync'}
      }
      started=true
      if(answer.run!==run){
        // The run that was begun here is over (after about two hours, or a new day).
        const lost=!!moves
        run=answer.run;moves='';random=dice(answer.seed);state=fresh();version++
        if(lost)return {...now(),error:'sync',note:'Your last run was too long ago. This is a new one.'}
      }
    }
    let next
    try{next=play(state,bet,power,clock(),random)}catch(e){
      if(['locked','bet','power'].includes(e.message))return {...now(),error:e.message}
      throw e
    }
    moves+=letter(bet,power);write({run,moves});state=next;version++
    if(state.end){state.end=opens;finish()}
    return now()
  }
  const message=await load()
  return message?{message}:{step,prize:day.prize,done:()=>day.done,saved:()=>result,again:load}
}

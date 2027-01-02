// A game with one prize a day (Stella's Magic Rose, Candy Cartel). Each answers step({action:'open'}) and
// step({action:'spin',version,bet,power}) with {state,version}. `rules` and `run` are the game's own rules.js and run.js.
//
// For Play4Perks points, inside the app: the luck comes from the server and a finished run is sent there (../points.js).
// Without a way to win points now: { message }, why. Otherwise { step, prize, done(), saved(), again() }.
export async function dailyGame({key,rules:{CAP,fresh,play},run:{dice,letter,replay},app,storage,clock=Date.now}){
  const read=()=>{try{return JSON.parse(storage.getItem(key))}catch{return null}}
  const write=value=>{try{storage.setItem(key,JSON.stringify(value))}catch{}}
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

// Without points, kept on this device only: for practice, and when the game is opened outside the app.
export function practiceGame({key,rules:{fresh,expire,play},storage,clock=Date.now,random=Math.random}){
  let kept={version:0,state:fresh()},lasting=true
  const save=()=>{try{storage.setItem(key,JSON.stringify(kept))}catch{lasting=false}}
  function load(){
    try{
      const saved=JSON.parse(storage.getItem(key))
      if(Number.isSafeInteger(saved?.version)&&Number.isSafeInteger(saved.state?.balance)&&saved.state.cells?.length===fresh().cells.length)kept=saved
    }catch{lasting=!!storage}
  }
  return async({action,version,bet,power})=>{
    if(lasting)load()
    const now=clock(),state=expire(kept.state,now)
    const answer=error=>({...kept,persistent:lasting,...(error&&{error})})
    if(state!==kept.state){kept={version:kept.version+1,state};save();return answer(action==='spin'&&'sync')}
    if(action==='open')return answer()
    if(version!==kept.version)return answer('sync')
    try{kept={version:version+1,state:play(state,bet,power,now,random)}}catch(e){
      if(['locked','bet','power'].includes(e.message))return answer(e.message)
      throw e
    }
    save()
    return answer()
  }
}

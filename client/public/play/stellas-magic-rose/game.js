import {stella} from './magic.js'
import {celebrate,clearLines} from './lines.js'
import {BETS,CAP,UNLOCK,SPIN_MS,play,fresh,PAYS,JACKPOT} from './rules.js'
import {localGame} from './local.js'
import {pointsGame} from './points-game.js'
import {media} from './media.js'
// In the app a finished run gives Play4Perks points, once a day (`prize`). Without that, and as practice, the
// points stay in the game and Play4Perks only counts how often and how long it is played.
const app=window.P4PPoints
let prize=null
const gift=()=>prize.prize+' free points'
let counting=false
const music=new Audio(media('throne.mp3'))
music.loop=true
let bus,noise,musicGain
function initAudio(){
 if(muted)return
 if(!ctx&&window.AudioContext){
 ctx=new AudioContext()
 bus=ctx.createGain();bus.gain.value=.76;bus.connect(ctx.destination)
 musicGain=ctx.createGain();musicGain.gain.value=.44
 ctx.createMediaElementSource(music).connect(musicGain).connect(ctx.destination)
 noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
 let samples=noise.getChannelData(0)
 for(let i=0;i<samples.length;i++)samples[i]=2*Math.random()-1
 }
 ctx?.resume()
 if(music.paused)music.play().catch(()=>{})
}
function effect(from,to,duration,volume,delay=0,air=false,pan=0){
 if(!ctx||muted||ctx.state==="closed"||!ctx.createStereoPanner)return
 const t=ctx.currentTime+delay,g=ctx.createGain(),p=ctx.createStereoPanner()
 p.pan.value=pan
 const src=air?ctx.createBufferSource():ctx.createOscillator()
 let filter=src
 if(air){
 src.buffer=noise;src.loop=true;filter=ctx.createBiquadFilter();filter.type='bandpass';filter.Q.value=1.5;src.connect(filter)
 }
 filter.frequency.setValueAtTime(from,t);filter.frequency.exponentialRampToValueAtTime(to,t+duration)
 g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(volume,t+Math.min(.07*duration,.1));g.gain.exponentialRampToValueAtTime(.0001,t+duration)
 filter.connect(g).connect(p).connect(bus);src.start(t);src.stop(t+duration)
}
function launch(){
 effect(175,42,.42,.36);effect(250,3400,1.4,.42,0,true)
 effect(780,180,3.1,.19,.1,true)
 for(let k=0;k<32;k++)effect(2100,750,.052,.075,k*.072+.0006*k*k,true,Math.sin(k*.2)*.6)
}
function lock(i){
 const p=(i-2)*.38
 effect(275,65,.18,.25,0,false,p);effect(4400,960,.105,.29,.005,true,p)
 effect(1500+120*i,1480+120*i,.21,.036,.027,false,p)
}
function sparkle(){
 for(let k=0;k<6;k++)effect(2600+k*450,2200+k*450,.44,.021,.045*k)
}
function pop(){
 effect(460,80,.32,.6);effect(3250,670,.16,.6,0,true)
 effect(5500,2650,1.85,.28,.09,true);effect(146,34,1.6,.51,.06)
 for(let i=0;i<20;i++)effect(950+i*110,920+i*110,.63,.034,.2+Math.random()*1.23,false,Math.random()*2-1)
}
function burst(x,y,num){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches||!Element.prototype.animate)return
 for(let i=0;i<num;i++){
 const piece=document.createElement('span')
 piece.className='petal';piece.style.left=x+'%';piece.style.top=y+'%'
 $('main').append(piece)
 const dx=(Math.random()-.5)*120,dy=5+Math.random()*44
 piece.animate([{transform:'translate(0,0)'},{transform:'translate('+dx*.65+'cqw,-'+dy+'cqw) rotate(220deg)',offset:.34},{transform:'translate('+dx+'cqw,95cqw) rotate(720deg)',opacity:0}],{duration:1100+Math.random()*1450,easing:'ease-out'}).onfinish=()=>piece.remove()
 }
}
const $=s=>document.querySelector(s)
const wait=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)))
const board=$('#board'), spin=$('#spin'), shade=$('#shade')
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
let state=fresh(), fun=null, version=-1, busy=true, selected=1, power=null
let ctx, muted=false, delta=0, offline=false, lastAct=-1, previousFocus
function pref(key){try{return localStorage.getItem(key)}catch{return null}}
function remember(key,value){try{localStorage.setItem(key,value)}catch{}}
let local=null,persistent=false
function startLocal(){
  let storage,locks
  try{storage=window.localStorage}catch{}
  try{locks=navigator.locks}catch{}
  local=localGame({key:'p4p.stella.v1',storage,locks})
}
startLocal()
function startAudio(){try{initAudio()}catch{mute(true)}}
function mute(value){
  muted=value
  $('#sound').classList.toggle('off',muted)
  $('#sound').setAttribute('aria-label',muted?'Enable audio':'Mute audio')
  if(muted){music.pause();ctx?.suspend()}
}
mute(pref('stella-muted')==='1')
$('#sound').onclick=()=>{mute(!muted);remember('stella-muted',muted?'1':'0');if(!muted)startAudio()}
// Server time controls the countdown even if the system clock changes.
const now=()=>local?Date.now():Math.round(performance.now()+delta)
const current=()=>fun||state
function clock(){
  let t=Math.max(0,Math.ceil((state.end-now())/1000))
  return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(n=>String(n).padStart(2,'0')).join(':')
}
const api=input=>local(input)
function accept(data){
  if(local)persistent=!!data.persistent
  if(!local&&data.version<version)return
  if(data.version!==version)power=null
  state=data.state;version=data.version
  if(!state.end)fun=null
  if(!current().paid)selected=1
  offline=false
}
const coords=[[112,849],[283,852],[613,849],[447,852],[781,1114],[781,849]]
const names=['Crown','Teardrop','Heart','Serpent','Rose','Chalice','Stella bottle','Wild rose']
function icon(n){
  if(n===6)return '<img class="bottle" src="'+media('bottle.png')+'" alt="Stella bottle">'
  let [x,y]=coords[n===7?4:n]
  return '<div class="icon" role="img" aria-label="'+names[n]+'" style="background-position:calc('+((63-x)/8.99)+' * var(--u)) calc('+((61-y)/8.99)+' * var(--u))"></div>'
}
for(let i=0;i<5;i++)board.insertAdjacentHTML('beforeend','<div class="reel"><div class="strip"></div></div>')
const reels=[...board.children]
function cells(list,offset,hits=[]){
 return list.map((n,k)=>'<div class="cell'+(hits.includes(k+offset)?' hit':'')+(n===7?' wild':'')+'">'+icon(n)+'</div>').join('')
}
function paint(i,s,land=false){
  reels[i].className='reel'+(land?' seated':'')
  reels[i].firstChild.innerHTML=cells(s.cells.slice(i*4,i*4+4),i*4,s.last?.hits)
}
function draw(){reels.forEach((r,i)=>paint(i,current()))}
function roll(){
  clearLines()
  launch()
  reels.forEach((r,i)=>{
    const strip=cells(Array.from({length:4},()=>Math.floor(Math.random()*6)),0)
    r.firstChild.innerHTML=strip+strip
    r.className='reel rolling'
  })
}
const surge=stella($('#magic'))
function lineSound(index,size,isBottle,delay){
  // Pan the shimmer with the traveling beam, followed by a glass impact.
  const f=740+index*220+(size-3)*116
  effect(240,2380,.44,.14,delay,true,-.52)
  effect(188,52,.24,.19,delay+.11)
  effect(f,f*.98,.34,.073,delay+.17,false,.12)
  effect(f*2.16,f*2.12,.39,.025,delay+.22,false,.51)
  effect(4800,1900,.53,.09,delay+.3,true,.64)
  if(size>3||isBottle)effect(115,40,.54,.32,delay+.22)
}
function blinkWin(last){
  const msg=last.runs.length+' '+(last.runs.length>1?'LINES':'LINE')+'  •  +'+last.win+' '+(last.win===1?'POINT':'POINTS')
  text('#notice',msg)
  $('#notice').classList.add('winning')
  for(const id of ['#value','#win']){
    const el=$(id);el.classList.remove('award');void el.offsetWidth;el.classList.add('award')
  }
}
async function jackpot(amount=null){
 const j=$('#jackpot'),pose=$('#act')
 // Choose one of the three illustrated sequences without an immediate repeat.
 lastAct=lastAct<0?Math.floor(Math.random()*3):(lastAct+1+Math.floor(Math.random()*2))%3
 const frame=n=>{pose.style.backgroundPosition=(n*50)+'% '+(lastAct*50)+'%'}
 $('#prize').textContent=amount===null?'JACKPOT PREVIEW':'+'+amount+' '+(fun?'PRACTICE ':'')+'POINTS'
 frame(reduced()?2:0)
 j.hidden=false
 pop()
 await wait(445)
 if(!reduced())frame(1)
 burst(50,52,24)
 await wait(lastAct===0?320:545)
 frame(2)
 sparkle()
 const wide=matchMedia('(min-aspect-ratio:11/10)').matches
 burst(wide?74:50,wide?33:49,46)
 if(lastAct===1)burst(wide?41:80,wide?48:18,16)
 await wait(lastAct===0?2475:2250)
 j.hidden=true
}
async function preview(){
 if(busy)return
 busy=true;startAudio();controls()
 const sample={cells:[0,6,3,2,0,6,1,4,0,6,2,4,0,3,3,4,1,2,5,1],last:{
  hits:[0,4,8,12,1,5,9,7,11,15],
  runs:[{ids:[0,4,8,12]},{ids:[1,5,9]},{ids:[7,11,15]}]
 }}
 try{
  reels.forEach((_,i)=>paint(i,sample,true))
  text('#notice','PREVIEW  •  3 LINES')
  surge();celebrate(sample,lineSound,true)
  await wait(1200)
  await jackpot()
 }finally{clearLines();busy=false;draw();hud()}
}
$('#act').setAttribute('role','img')
$('#act').setAttribute('aria-label','Stella celebrating a jackpot')
const fmt=n=>n.toLocaleString('en-US')
function text(sel,t){const el=$(sel);if(el.textContent!==String(t))el.textContent=t}
const chips=BETS.map(bet=>{
 let el=document.createElement('button')
 el.textContent=bet
 el.setAttribute('aria-label','Bet '+bet+(bet===1?' point':' points'))
 el.onclick=()=>{
   if(busy||!current().paid||current().end||current().balance<bet)return
   selected=bet;startAudio();lock(2);hud()
 }
 $('#bets').append(el)
 return el
})
function controls(){
 const s=current(),cool=!!s.end,waitFor=!fun&&s.ready>now()
 const short=s.paid&&selected>s.balance
 spin.disabled=busy||offline||(!cool&&(waitFor||short))
 $('#help').disabled=$('#payout').disabled=$('#balance').disabled=busy
 chips.forEach((b,i)=>{
    b.disabled=busy||offline||cool||!s.paid||BETS[i]>s.balance
    b.setAttribute('aria-pressed',String(s.paid&&!cool&&!short&&selected===BETS[i]))
 })
 text('#caption',cool?'Play':'Spin')
 text('#cost',cool?'Practice':!s.paid?'Free':short?'Pick bet':selected+' '+(selected===1?'point':'points'))
}
function setGoal(){
 const s=current()
 const scope=$('#scope')
 scope.hidden=persistent||!!state.end
 if(!scope.hidden)text('#scope','Not saved')
 const status=state.end?(fun?'Practice  ':'Reset  ')+clock():s.paid?'Goal  500 pts':'Twist at 100 🐍'
 text('#goal',status)
 $('#goal').classList.toggle('twist',!state.end&&!s.paid)
 if($('#count'))text('#count',clock())
}
function hud(){
 const s=current(),r=s.last
 controls()
 text('#value',fmt(s.balance));text('#win',r?.win?'+'+fmt(r.win):'0')
 const level=Math.min(10,1+Math.floor(s.high/50))
 const stars=s.high===CAP?3:Math.floor(s.high%50*3/50)
 const mode=fun?'Practice':s.end?'Reward banked':s.paid?'Point play':'Double payouts'
 text('#level','Lv '+level+'  '+'★'.repeat(stars)+'☆'.repeat(3-stars))
 setGoal()
 $('#fill').style.width=s.fire*20+'%'
 const status=s.end?(fun?'Practice complete':'500 banked'):s.power?(power==='strike'?'Triple win':power==='gaze'?'Wild reel':'Pick a power'):s.fire===5?'Wild ready':'Inferno '+s.fire+'/5'
 const summary=!r?(prize&&!fun?(s.end?gift()+' won today':'Reach 500 · Win '+gift()):s.paid?'Match 3 in a row':'2× wins · Match 3') :r.bust?'Restarted at 0':(r.bet?'Bet '+r.bet:'2×')+'  ·  '+(r.win?'Won '+r.win:'No win')
 text('#notice',s.paid&&!s.end&&selected>s.balance?'Select a smaller bet to continue':summary+'   •   '+status)
 const goal=s.paid?CAP:UNLOCK
 $('#desktopStats').innerHTML='<strong>'+mode+'</strong><div>'+s.balance+' / '+goal+' points'+(s.end?'':'  ·  '+(s.paid?'Bank the reward':'Opening round'))+'</div><div id="goalTrack"><span style="width:'+Math.min(100,s.balance/goal*100)+'%"></span></div>'
}
function storageNote(){
 return '<p class="storage-note">'+(persistent?'Your game is saved on this device.':'This browser could not save your game. It lasts until you leave.')+'</p>'
}
function dialog(title,body,buttons){
 previousFocus=document.activeElement
 const a=$('article')
 a.innerHTML='<h1 id="heading">'+title+'</h1>'+body
 $('#table').inert=true
 shade.hidden=false
 for(const [label,fn] of buttons){
   const b=document.createElement('button')
   b.textContent=label
   b.onclick=()=>{closeDialog();fn?.()}
   a.append(b)
 }
 a.scrollTop=0
 const heading=$('#heading')
 heading.tabIndex=-1
 heading.focus({preventScroll:true})
}
function closeDialog(){
 shade.hidden=true;$('#table').inert=false
 const focus=previousFocus?.tagName==='BUTTON'&&!previousFocus.disabled?previousFocus:spin
 focus.focus({preventScroll:true})
}
function history(){
 const s=current()
 const actions=[['Back to game']]
 if(fun)actions.push(['Leave practice',leavePractice])
 const rows=s.history.map(t=>'<tr><td>'+t.before+'</td><td>'+(t.bet?'−'+t.bet:'Free')+'</td><td>+'+t.win+'</td><td>'+t.balance+'</td></tr>').join('')
 dialog(fun?'Practice history':'Point history','<p>Balance <strong>'+s.balance+'</strong>'+(prize?'':' · Banked <strong>'+fmt(state.total)+'</strong>')+'</p>'+
 storageNote()+
 (rows?'<table><thead><tr><th>Before</th><th>Bet</th><th>Win</th><th>After</th></tr></thead><tbody>'+rows+'</tbody></table><p>Latest spin first · Up to 12 spins</p>':'<p>Spin to start your history.</p>')+
 (prize&&!fun?'<p>Reach 500 here to win <strong>'+gift()+'</strong> for your Play4Perks meter.</p>':'<p>These points stay in this game. They are not Play4Perks points.</p>'),actions)
}
function help(){
 const actions=[['Preview hits & jackpot',preview],['View payouts',payout]]
 if(fun)actions.push(['Leave practice',leavePractice])
 actions.push(['Back to game'])
 dialog('How to play','<p>Start free. Match 3 or more in a row for double payouts. Five roses make the next center reel wild.</p><p>At <strong>100 points</strong> all six symbols return. Choose a bet and check the cost on Spin. Bets continue below 100. At zero, free spins return.</p><p>'+(prize?'Reach <strong>500</strong> to win <strong>'+gift()+'</strong>. They go into your weekly Play4Perks meter, like in the other mini games. A new run opens every night at 12 AM Eastern.':'Reach <strong>500</strong> to bank the reward. A new run opens 24 hours later.')+' Practice has its own balance. Tap Balance to view history or leave practice.</p><p>Each 50 points advances a level, up to level 10. A new high crossing 125, 250 or 375 unlocks a power for your next spin.</p><p>'+(prize?'The balance and the bets stay in this game. Only the '+gift()+' go to Play4Perks.':'Points stay in this game. They are not Play4Perks points and have no cash value.')+'</p>'+storageNote(),actions)
}
function payout(){
 dialog('Win table','<p>Match adjacent symbols horizontally on any row. The longest run per row pays. Winning rows add together.</p><table><tr><th>Symbols</th><th>Pays</th></tr>'+
  Object.entries(PAYS).map(([n,m])=>'<tr><td>'+n+' matching</td><td>'+m+'×</td></tr>').join('')+
 '<tr><td>3 Stella bottles</td><td>'+JACKPOT+'×</td></tr></table><p>Opening spins double every payout shown here. At 100 points the full six-symbol set returns and each multiplier applies to your bet. The win includes any returned stake.</p><p>Spin five of a new run features bottles. Other spins have a 1 in 42 bottle chance. Wild roses substitute for regular symbols.</p><p>You can bank up to 500 points per run. A win near 500 only credits what is needed to reach the cap.</p>',[['Back to game'],['How to play',help]])
}
function choose(){
 const s=current()
 if(!s.power)return
 const choices=[['Serpent Strike · Triple win',()=>setPower('strike')]]
 if(s.fire!==5)choices.unshift(['Golden Gaze · Wild reel',()=>setPower('gaze')])
 dialog('Stella’s blessing',s.fire===5?'<p>Your next spin already has a wild reel. Multiply any win by three.</p>':'<p>Choose a power for your next spin.</p>',choices)
}
function setPower(value){power=value;hud()}
async function victory(){
 if(prize)return prizeWon()
 dialog('500 points banked','<p>Your next free run opens in</p><h1 id="count">'+clock()+'</h1><p>'+(state.total?'Banked in this game · '+fmt(state.total):'')+'</p><p>These points stay in this game. They are not Play4Perks points.</p>',[['Practice',practice],['View board']])
}
async function prizeWon(){
 const next='<p>Your next free run opens in</p><h1 id="count">'+clock()+'</h1>',more=[['Practice',practice],['View board']]
 if(!prize.saved())return dialog('You won today’s '+gift(),next,more)
 text('#notice','Saving your free points…')
 const answer=await prize.saved()
 if(!shade.hidden)closeDialog()
 hud()
 if(prize.done())return dialog('You won '+answer.added+' free points',"<p>"+safe(answer.message)+'</p>'+next,more)
 dialog('Your points are not saved yet','<p>'+safe(answer.message||'Please try again.')+'</p>',[['Try again',async()=>{busy=true;controls();const problem=await prize.again();busy=false;if(problem)return dialog('Please try again','<p>'+safe(problem)+'</p>',[['Try again',()=>location.reload()]]);sync(true)}]])
}
const safe=words=>String(words||'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';')
// Nothing can be won now: why, and the game goes on with points of its own.
async function playForPractice(message){
 prize=null;startLocal();version=-1
 accept(await api({action:'open'}));draw();hud()
 dialog('Playing for practice','<p>'+safe(message)+'</p><p>The points of this game stay in the game.</p>',[['Play']])
}
function practice(){fun=fresh();selected=1;power=null;draw();hud()}
function leavePractice(){fun=null;power=null;selected=1;draw();hud()}
function after(){
 const s=current()
 if(s.end){
   counting=false;app?.over()
   burst(50,20,70)
   if(fun)dialog('Practice complete','<p>500 practice points. '+(prize?'They stay in this game.':'Your banked points are unchanged.')+'</p>',[['Practice again',practice],['View board',leavePractice]])
   else victory()
 }else if(s.last?.bust){
   dialog('Free spins restored','<p>Your balance reached zero. Spin for free again.</p>',[['Back to free play']])
 }else if(s.last?.unlocked)unlocked()
 else if(s.power)choose()
}
function unlocked(){
 const s=current()
 dialog('Point play unlocked','<p>You have <strong>'+s.balance+' points</strong>. Choose a bet below the reels. Each spin now costs the amount shown on the button, even if you dip below 100.</p><p>Reach 500 to '+(fun?'complete practice':prize?'win '+gift():'bank your reward')+'. At zero, free play starts again.</p>',[['Choose bet',()=>{if(s.power)choose();else chips[0].focus({preventScroll:true})}]])
}
$('#help').onclick=help;$('#payout').onclick=payout;$('#balance').onclick=history
function errorDialog(e){
 offline=true
 dialog('Check your balance','<p>The game could not confirm your balance. Reconnect to see the saved result before spinning again.</p>',[['Reconnect',()=>sync(true)]])
}
async function sync(show=false){
 if(busy&&version>=0)return
 busy=true;controls()
 const prior=state,first=version<0
 try{
   const data=await api({action:'open'})
   accept(data)
   if(prior.end&&!state.end&&!shade.hidden)closeDialog()
   draw();hud()
   if(prior.end&&!state.end&&!state.paid)dialog('Your next run is ready','<p>'+(prize?'You can win '+gift()+' again.':'Your 24-hour wait is over. Your banked points are safe.')+'</p>',[['Back to free play']])
   else if(show&&state.end&&!fun)victory()
   else if(!prior.paid&&state.paid&&!state.end&&shade.hidden&&(!first||!state.last||state.last.unlocked))unlocked()
   else if(current().power&&!power&&shade.hidden)choose()
 }catch(e){errorDialog(e)}
 finally{busy=false;controls()}
}
async function spinOnce(){
 if(busy||!shade.hidden||spin.disabled)return
 const s=current()
 if(s.end){if(fun)return after();return victory()}
 if(fun&&state.end<=now())return sync()
 if(s.power&&!power)return choose()
 const inPractice=!!fun
 // A run for points begins at the server itself.
 if(!counting&&(!prize||inPractice)){counting=true;app?.start()}
 const bet=s.paid?selected:0
 const start=performance.now()
 busy=true;controls()
 try{
   startAudio()
   const pending=inPractice?Promise.resolve({state:play(s,bet,power,now())}):api({action:'spin',version,bet,power})
   roll()
   text('#notice',s.fire===5||power==='gaze'?'Inferno Rebirth  •  Wild center reel':power==='strike'?'Serpent Strike  •  Triple win':bet?'Spinning  •  Bet '+bet:'2× wins  •  Opening spin')
   const data=await pending
   if(data.practice)return await playForPractice(data.message)
   if(data.error){
     accept(data);draw();hud()
     text('#notice','Balance refreshed  •  No new bet placed')
     if(state.end)victory()
     else if(!s.paid&&state.paid)unlocked()
     else if(state.power&&!power)choose()
     else if(data.note)dialog('New run','<p>'+data.note+'</p>',[['Play']])
     return
   }
   const result=data.state,last=result.last
   if(bet)text('#value',s.balance-bet)
   await wait(1150-(performance.now()-start))
   for(let i=0;i<5;i++){await wait(370);paint(i,result,true);lock(i)}
   if(inPractice){fun=result;power=null;if(!fun.paid)selected=1}
   else accept(data)
   hud()
   if(last.win){
     surge();blinkWin(last);celebrate(result,lineSound)
     const multi=last.runs.length>1
     if(multi||last.jackpot)sparkle()
     if(last.jackpot){
       await wait(1150)
       await jackpot(last.win)
     }else{
       if(multi||last.win>=8*(bet||2)){
         const wide=matchMedia('(min-aspect-ratio:11/10)').matches
         burst(wide?39:74,wide?29:17,multi?16:9)
       }
       if(result.end||last.win>=8*(bet||2))await reaction()
     }
   }
   await wait(SPIN_MS-(performance.now()-start))
   if(last.win){$('#notice').classList.remove('winning');hud()}
   after()
 }catch(e){
   draw()
   if(inPractice)text('#notice','Practice paused. Try again.')
   else errorDialog(e)
 }finally{
   $('#jackpot').hidden=true;$('#notice').classList.remove('winning');busy=false;controls()
 }
}
spin.onclick=spinOnce
async function reaction(){
 if(reduced())return
 const look=document.createElement('div')
 look.className='expression'
 const row=Math.floor(Math.random()*3)
 look.style.backgroundPosition='0% '+row*50+'%'
 $('#portrait').append(look)
 await wait(310);look.style.backgroundPosition='50% '+row*50+'%'
 await wait(300);look.style.backgroundPosition='100% '+row*50+'%'
 await wait(610);look.remove()
}
for(let i=0;i<22;i++)$('#dust').insertAdjacentHTML('beforeend','<i style="left:'+Math.random()*98+'%;animation-delay:-'+Math.random()*6+'s"></i>')
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){music.pause();ctx?.suspend()}
 else{if(ctx)startAudio();if(version>=0&&!busy&&(shade.hidden||state.end)&&!offline)sync()}
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!shade.hidden&&!offline&&(!current().power||power))closeDialog()
 if(e.key===' '&&e.repeat)e.preventDefault()
})
setInterval(()=>{
 if(busy||offline||version<0||document.hidden)return
 if(state.end&&now()>=state.end){sync();return}
 if(state.end)setGoal()
 if(spin.disabled&&current().ready<=now())controls()
},200)
window.addEventListener('pageshow',e=>{
 if(e.persisted&&version>=0&&!busy&&!offline)sync(true)
})
window.addEventListener('storage',e=>{
 if(e.key==='p4p.stella.v1'&&!busy&&!offline&&!document.hidden&&shade.hidden)sync()
})
draw()
async function begin(){
 if(!app?.inApp)return sync(true)
 let storage
 try{storage=window.localStorage}catch{}
 const game=await pointsGame({app,storage})
 if(!game.step){busy=true;return playForPractice(game.message).finally(()=>{busy=false;controls()})}
 prize=game;local=game.step
 return sync(true)
}
export const ready=begin()

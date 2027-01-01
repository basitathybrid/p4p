// The opening picture: it fills its bar while the pictures load, then opens the game.
import {media} from './media.js'
const $=id=>document.getElementById(id)
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const start=performance.now(),least=reduce?0:2450
let assets=0,readyAt=null,stopped=false
const part=(promise,worth)=>promise.then(()=>{assets+=worth})
const picture=async name=>{const img=new Image();img.src=media(name);await img.decode()}
const show=value=>{$('percent').textContent=value+'%';$('bar').setAttribute('width',563*value/100)}
function failed(){
  if(readyAt!==null)return
  stopped=true
  $('status').textContent='LOADING PAUSED'
  $('retry').hidden=false
}
$('retry').onclick=()=>location.reload()
const late=setTimeout(failed,30000)
Promise.all([
  part(import('./game.js').then(game=>game.ready),31),
  part(picture('stella.png'),32),part(picture('bottle.png'),15),part(picture('stella-poses.png'),15)
]).then(()=>clearTimeout(late),failed)
function open(){
  $('startup').classList.add('exit')
  setTimeout(()=>{
    document.querySelector('main').removeAttribute('inert')
    document.querySelector('#shade:not([hidden]) #heading')?.focus({preventScroll:true})
    $('startup').remove()
  },reduce?0:420)
}
function update(time){
  if(stopped)return
  const elapsed=time-start,t=reduce?1:Math.min(1,Math.max(0,(elapsed-120)/(least-120)))
  if(assets===93&&elapsed>=least&&readyAt===null)readyAt=time
  const value=readyAt===null?Math.floor(Math.min(93,assets+Math.min(24,elapsed/155))*(1-(1-t)**1.38)):reduce?100:Math.min(100,93+Math.floor((time-readyAt)/46))
  show(value)
  if(value<100)requestAnimationFrame(update)
  else setTimeout(open,reduce?0:180)
}
requestAnimationFrame(update)

const motion=matchMedia('(prefers-reduced-motion: reduce)')
const palette={3:'#ffad18',4:'#39efff',5:'#de86ff',bottle:'#ff4167'}
function coins(start,dest,count,delay,color){
 const x0=start.left+start.width*.5,y0=start.top+start.height*.5
 const dx=dest.left+dest.width*.5-x0,dy=dest.top+dest.height*.5-y0
 for(let i=0;i<count;i++){
   const el=document.createElement('i')
   el.className='creditSpark'
   el.style.cssText='left:'+x0+'px;top:'+y0+'px;--hue:'+color
   document.body.append(el)
   const mid=(Math.random()-.5)*start.width*.59
   const arc=20+Math.random()*35
   const track=Array.from({length:17},(_,k)=>{
     const t=k/16,e=t*t
     const x=t*dx+4*t*(1-t)*mid,y=e*dy-4*t*(1-t)*arc
     return {transform:'translate('+x+'px,'+y+'px) scale('+(1.28-.85*t)+')',opacity:k===16?0:1}
   })
   el.animate(track,{duration:420+Math.random()*90,delay:delay+i*24,easing:'ease-in'}).onfinish=()=>el.remove()
 }
}
export function clearLines(){
 document.querySelector('#board').classList.remove('paying')
 document.querySelector('#traces').replaceChildren()
}
export function celebrate(result,tone,preview=false){
 const {last}=result
 if(!last?.runs?.length)return
 const board=document.querySelector('#board'), traces=document.querySelector('#traces')
 clearLines()
 const amountOverflows=last.raw>last.win
 const dest=document.querySelector('#balance').getBoundingClientRect()
 const symbols=board.querySelectorAll('.cell')
 const boxes=[]
 last.runs.forEach(({ids,amount},i)=>{
    const row=ids[0]%4,col=Math.floor(ids[0]/4)
    const bottle=result.cells[ids[0]]===6
    const hue=palette[bottle?'bottle':ids.length]
    const delay=80*i
    for(let j=0;j<ids.length;j++){
       const cell=symbols[ids[j]]
       cell.style.setProperty('--hue',hue)
       cell.style.setProperty('--beat',delay+65*j+'ms')
    }
    const box=document.createElement('div')
    box.className='payline'
    box.style.cssText='--hue:'+hue+';--lag:'+delay+'ms;top:'+row*25+'%;left:'+col*20+'%;width:'+ids.length*20+'%'
    const value=preview?(bottle?'JACKPOT':ids.length+' MATCH'):(amountOverflows?(i===0?'+'+last.win:''):'+'+amount)
    box.innerHTML='<div class="beam"></div><div class="comet"></div>'+(value?'<b>'+value+'</b>':'')
    traces.append(box)
    boxes.push([box,hue,delay,ids.length])
    tone(i,ids.length,bottle,delay/1000)
 })
 board.classList.add('paying')
 if(!motion.matches&&!preview&&Element.prototype.animate){
   for(const [box,hue,d,n] of boxes)coins(box.getBoundingClientRect(),dest,2+n,440+d,hue)
 }
 setTimeout(clearLines,1410)
}

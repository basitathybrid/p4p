import {media} from './media.js'
// Positions are in the original 899px illustration's coordinate system.
// Each joint pivots independently. The wordmark and controls stay stationary.
const {sin,cos,PI}=Math
const clamp=x=>Math.max(0,Math.min(1,x))
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const sheet=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})

function pieces(art){
  // Soft edges let adjacent sprites overlap inside the hair and costume.
  function sprite(x,y,w,h,shape,feather=7){
    const layer=sheet(w,h),g=layer.getContext('2d')
    g.save()
    g.translate(-x-2048,-y)
    g.shadowOffsetX=2048
    g.shadowColor='#000'
    g.shadowBlur=feather
    g.fill(new Path2D(shape))
    g.restore()
    g.globalCompositeOperation='source-in'
    g.drawImage(art,-x,-y)
    return c=>c.drawImage(layer,x,y)
  }
  return {
    body:sprite(180,264,449,255,'M215 458L223 360L342 308L374 279L507 300L591 375L613 466L559 491L319 476L232 474Z',15),
    head:sprite(234,37,384,344,'M251 258L254 60L323 49L451 41L550 42L588 130L548 165L602 223L575 289L538 348L454 340L395 315L303 335Z',8),
    earring:sprite(333,237,63,82,'M346 248L382 247L389 283L372 311L346 308Z',4),
    rose:sprite(573,136,229,193,'M585 255L600 190L654 150L712 147L781 197L789 255L746 276L684 310L606 305Z',10),
    hand:sprite(578,251,235,200,'M591 404L613 344L692 320L708 270L807 268L796 351L690 406L651 424L597 423Z',8),
    snakes:[
      [sprite(87,68,186,161,'M104 148L120 81L254 84L261 182L236 206L156 201Z'),152,183,201,118],
      [sprite(616,42,197,130,'M627 121L666 50L794 53L806 151L716 156L696 132Z'),651,119,746,87],
      [sprite(103,284,197,120,'M122 340L183 293L276 292L287 348L278 384L152 382Z'),143,370,225,322],
      [sprite(658,374,187,157,'M671 425L706 386L800 393L834 479L819 526L763 514L721 461Z'),682,418,774,438]
    ]
  }
}
function pivot(c,x,y,angle){
  c.translate(x,y);c.rotate(angle);c.translate(-x,-y)
}
function halo(color){
  const el=sheet(64,64),p=el.getContext('2d')
  if(!p)return null
  const light=p.createRadialGradient(32,32,0,32,32,32)
  light.addColorStop(0,'#fff8cb');light.addColorStop(.12,color+'de')
  light.addColorStop(.38,color+'52');light.addColorStop(1,color+'00')
  p.fillStyle=light;p.fillRect(0,0,64,64)
  return el
}
const ember=halo('#ff8707'),lilac=halo('#ed73ff'),moon=halo('#ffd669')
function glow(c,x,y,r,alpha,texture=ember){
  c.globalAlpha=clamp(alpha)
  c.drawImage(texture,x-r,y-r,r*2,r*2)
  c.globalAlpha=1
}
function sparkle(c,x,y,r,a,rot){
  c.save();c.translate(x,y);c.rotate(rot);c.globalAlpha=clamp(a)
  c.drawImage(moon,-r,-r,r*2,r*2)
  c.fillStyle='#fff6cb'
  for(let i=0;i<3;i++){
    c.rotate(PI/3);c.beginPath();c.moveTo(-r,0);c.lineTo(0,-r*.085)
    c.lineTo(r,0);c.lineTo(0,r*.085);c.fill()
  }
  c.restore()
}
function lid(c,x,y,w,angle,amount){
  c.save();c.translate(x,y);c.rotate(angle)
  const h=w*.35,dy=h*(-.84+amount*1.88)
  const metal=c.createLinearGradient(0,-h,0,h)
  metal.addColorStop(0,'#2f0c0a');metal.addColorStop(.46,'#b86232');metal.addColorStop(1,'#390d0a')
  c.fillStyle=metal
  c.beginPath();c.moveTo(-w,0);c.quadraticCurveTo(0,-2.65*h,w,0)
  c.quadraticCurveTo(0,2*dy,-w,0);c.fill()
  c.strokeStyle='#180309';c.lineWidth=3.8;c.beginPath();c.moveTo(-w-3,-2);c.quadraticCurveTo(0,2*dy,w+1,0);c.stroke()
  c.restore()
}
// A particle follows a curved stream for its first half second, then drifts
// with the rising heat. Distance changes its projected size and brightness.
function field(){
  const origins=[[682,242,1],[649,351,-1],[365,283,-1],[299,232,-1],[514,129,1],[472,91,-1],[231,352,-1]]
  return Array.from({length:146},(_,i)=>{
    const [x,y,side]=origins[i%origins.length]
    return {x,y,side,phase:Math.random(),life:1.7+Math.random()*2.6,depth:.42+Math.random()*.92,
      freq:3+Math.random()*4,speed:90+Math.random()*220,rise:85+Math.random()*206,
      twist:2*PI*Math.random(),size:1.4+Math.random()*2.9,star:i%9===0,color:i%5===0?lilac:i%3?moon:ember}
  })
}
function dust(c,particles,t,pulse){
  c.save();c.globalCompositeOperation='lighter'
  for(const p of particles){
    const k=(p.phase+t/p.life)%1,turn=t*1.9+p.twist+p.freq*k
    const x=p.x+p.side*p.speed*k+sin(turn)*33*k+cos(turn*.75)*14
    const y=p.y-p.rise*k*k-54*k+sin(1.5*turn)*k*24+sin(turn)*16
    if(x<2||x>897||y<43||(x>382&&x<522&&y>130&&y<251))continue
    const a=clamp(k*9)*clamp((1-k)*3)*clamp((y-42)/50)*(.62+.35*sin(turn*4))*p.depth
    const r=p.size*p.depth*(1+pulse*.85)
    if(p.star)sparkle(c,x,y,r*3.7,a,t*1.25+p.twist)
    else{
      glow(c,x,y,r*3.2,a*.68,p.color)
      c.globalAlpha=clamp(a*1.25);c.fillStyle='#fff1b6'
      c.beginPath();c.arc(x,y,r*.49,0,2*PI);c.fill()
    }
  }
  c.restore()
}
// Fine strands of magic orbit Stella's hand and stream off the floating bloom.
function wisps(c,t,pulse){
  c.save();c.globalCompositeOperation='lighter'
  for(let j=0;j<3;j++){
    const a=t*(1.55+j*.2)+j*2.094
    const trail=c.createLinearGradient(0,325,0,80)
    trail.addColorStop(0,'#ff801300');trail.addColorStop(.24,'#ffb931df')
    trail.addColorStop(.54,'#ffe593bb');trail.addColorStop(1,'#ff771500')
    c.lineWidth=1.25+pulse;c.strokeStyle=trail;c.beginPath()
    for(let step=0;step<=80;step++){
      const u=step/80,th=a+u*6.05,r=50+70*sin(u*PI)
      const x=685+r*cos(th),y=335-u*259+19*sin(th)
      if(!step||sin(th)<-.1)c.moveTo(x,y)
      else c.lineTo(x,y)
    }
    c.stroke()
    const k=(t*.55+j/3)%1,r=50+70*sin(PI*k)
    glow(c,685+r*cos(a+k*6.05),335-k*259+19*sin(a+k*6.05),9+7*pulse,sin(PI*k))
  }
  c.restore()
}
export function stella(canvas){
 const c=canvas.getContext('2d')
 if(!c||!ember||!lilac||!moon)return ()=>{}
 const art=new Image(),particles=field()
 let rig,last=0,t=0,request=0,win=-10,nextBlink=2.2
 const render=ms=>{
   request=requestAnimationFrame(render)
   if(ms-last<30)return
   t+=Math.min(.08,(ms-last)/1000);last=ms
   const dt=t-win, pulse=dt<1.55?sin(PI*dt/1.55)**2:0
   const breath=sin(t*1.84-.3)+.22*sin(t*3.68)
   const lift=-1-3.9*breath
   const angle=.019*sin(t*1.19)+.009*sin(t*2.33+.4)-.024*pulse
   c.clearRect(0,0,899,602)
   c.save()
   c.translate(sin(t*1.05)*1.9,lift)
   rig.body(c)
   c.save()
   pivot(c,426,325,angle)
   c.translate(0,1.35*sin(t*1.53))
   rig.head(c)
   c.save();pivot(c,364,248,.087*sin(2.42*t)-angle*.9);rig.earring(c)
   sparkle(c,365,285,12,.25+.65*Math.max(0,sin(t*3)),t*.77);c.restore()
   if(t>nextBlink+.22)nextBlink=t+2.85+Math.random()*3.8
   if(t>=nextBlink){
     const a=clamp(sin(PI*(t-nextBlink)/.22)*1.4)
     lid(c,431,178,25,.16,a);lid(c,501,195,15,.32,a)
   }else{
     const aura=.12+.21*(.5+.5*sin(2.75*t))+pulse*.56
     glow(c,434,179,15+pulse*9,aura);glow(c,498,194,12+pulse*8,aura)
   }
   sparkle(c,465,83,16+pulse*12,.15+.82*Math.pow(Math.max(0,cos(t*2.1)),4)+pulse,t)
   c.restore()
   glow(c,479,405,20,.15+(.5+.5*sin(t*2))*.19+pulse*.55)
   c.restore()
   rig.snakes.forEach(([draw,x,y,eyeX,eyeY],i)=>{
     c.save()
     const a=t*(1.5+.15*i)+i*2.85
     pivot(c,x,y,.053*sin(a)+.019*cos(2*a)+.038*pulse)
     c.translate(2.25*cos(a),2.6*sin(a*1.3))
     draw(c)
     glow(c,eyeX,eyeY,13+7*pulse,.2+.34*(.5+.5*cos(a*2))+pulse)
     c.restore()
   })
   c.save()
   pivot(c,610,412,.039*sin(t*1.94)-pulse*.045)
   rig.hand(c);sparkle(c,722,355,11,.3+.62*sin(t*3.5),t);c.restore()
   c.save();c.translate(2*sin(t*1.24),8*sin(t*2.03+.45)-pulse*7)
   pivot(c,686,236,.049*sin(t*1.7));rig.rose(c)
   c.globalCompositeOperation='lighter'
   glow(c,683,230,132,.055+.04*sin(t*5.1)+pulse*.26)
   sparkle(c,675,212,17,.3+.25*sin(t*2.8)+pulse,t*1.83)
   c.restore()
   wisps(c,t,pulse);dust(c,particles,t,pulse)
 }
 function resume(){
   cancelAnimationFrame(request)
   if(!rig||document.hidden||reduced.matches){c.clearRect(0,0,899,602);return}
   last=performance.now();request=requestAnimationFrame(render)
 }
 art.onload=()=>{rig=pieces(art);resume()}
 art.src=media('stella.png')
 document.addEventListener('visibilitychange',resume)
 reduced.addEventListener?.('change',resume)
 return ()=>{win=t}
}

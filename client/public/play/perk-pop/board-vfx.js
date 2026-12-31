/* Perk Pop board magic. Decorative only: gameplay and reward values stay in app.js. */
(() => {
  'use strict';

  const MAX_SOURCES=8, MAX_BATCHES=2, FLIGHT_MS=590, FLIGHT_LEAD=55, FRAGMENT_MS=480, CSS_GRACE_MS=700;
  const COLORS=['#82f4ff','#ffe398','#dfabff','#ffb9eb','#b8f897','#f3b9ff'];
  const sessions=new Set(), pulses=new Map();
  let layer=null, active=false, configuredMotion=true, crownTimer=null, crownEnd=null, crownNode=null, lastCrown=null, pulseSerial=0;
  let media=null;
  try{media=window.matchMedia?.('(prefers-reduced-motion: reduce)')||null;}catch{}

  function motionAllowed(requested=true){
    return requested!==false&&configuredMotion&&!document.hidden&&!media?.matches&&!document.documentElement?.classList.contains('reduced-motion');
  }
  function pointOf(node){
    if(!node||node.isConnected===false)return null;
    for(let parent=node;parent;parent=parent.parentElement)if(parent.hidden)return null;
    let rect;
    try{rect=node.getBoundingClientRect?.();}catch{return null;}
    if(!rect||![rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0)return null;
    return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,width:rect.width,height:rect.height};
  }
  function element(tag,className){const node=document.createElement(tag);if(className)node.className=className;return node;}
  function css(node,name,value){node.style.setProperty(name,String(value));}
  function remove(node){if(node?.remove)node.remove();else node?.parentNode?.removeChild(node);}
  function immediate(reason){return Promise.resolve({reason,animated:false});}
  function ensureLayer(){
    if(layer?.isConnected!==false&&layer)return layer;
    if(!document.body)return null;
    layer=element('div','perk-vfx-layer');layer.id='perkVfxLayer';layer.setAttribute('aria-hidden','true');
    document.body.appendChild(layer);return layer;
  }
  function clearPulse(target){
    const pulse=pulses.get(target);if(!pulse)return;
    clearTimeout(pulse.timer);target.classList.remove('vfx-balance-hit','vfx-balance-hit-alt');pulses.delete(target);
  }
  function pulse(target){
    if(!pointOf(target)||!motionAllowed())return;
    clearPulse(target);
    while(pulses.size>=MAX_BATCHES)clearPulse(pulses.keys().next().value);
    const record={timer:null},alternate=(++pulseSerial%2)===0;
    target.classList.add('vfx-balance-hit');if(alternate)target.classList.add('vfx-balance-hit-alt');
    record.timer=setTimeout(()=>{if(pulses.get(target)===record)clearPulse(target);},360);
    pulses.set(target,record);
  }
  function begin(kind,budget=1){
    while(sessions.size&&(sessions.size>=MAX_BATCHES||[...sessions].reduce((count,session)=>count+session.budget,0)+budget>MAX_SOURCES))sessions.values().next().value.finish('replaced');
    const root=ensureLayer();if(!root)return null;
    const group=element('div',`vfx-batch vfx-${kind}-batch`);root.appendChild(group);
    let resolve;
    const promise=new Promise(done=>{resolve=done;});
    const session={group,promise,budget,timers:new Set(),finished:false,arrival:null,
      later(callback,delay){
        if(session.finished)return null;
        const timer=setTimeout(()=>{session.timers.delete(timer);if(!session.finished)callback();},delay);
        session.timers.add(timer);return timer;
      },
      finish(reason='complete'){
        if(session.finished)return;session.finished=true;
        session.timers.forEach(clearTimeout);session.timers.clear();
        if(reason==='complete'&&session.arrival)pulse(session.arrival);
        remove(group);sessions.delete(session);
        if(!sessions.size){remove(layer);layer=null;}
        resolve({reason,animated:true});
      }
    };
    sessions.add(session);return session;
  }
  function finishAll(reason){
    [...sessions].forEach(session=>session.finish(reason));
    [...pulses.keys()].forEach(clearPulse);
  }
  function sourceNodes(indices){
    if(!Array.isArray(indices))return [];
    const result=[],seen=new Set();
    for(const index of indices){
      if(!Number.isInteger(index)||index<0||index>=49||seen.has(index))continue;
      seen.add(index);
      const tile=document.querySelector?.(`#board .tile[data-index="${index}"]`);
      const art=tile?.querySelector?.('.piece-art'),position=pointOf(tile);
      if(!art||!position)continue;
      const type=Number(art.dataset?.type);
      result.push({index,tile,art,position,id:tile.dataset?.id,tint:COLORS[type]||COLORS[0]});
    }
    return result;
  }
  function sample(sources,rowOrigin){
    if(sources.length<=MAX_SOURCES)return sources;
    if(Number.isInteger(rowOrigin)){
      const row=Math.floor(rowOrigin/7),main=sources.filter(source=>Math.floor(source.index/7)===row);
      const others=sources.filter(source=>Math.floor(source.index/7)!==row);
      return main.concat(others.slice(0,MAX_SOURCES-main.length)).slice(0,MAX_SOURCES);
    }
    return Array.from({length:MAX_SOURCES},(_,i)=>sources[Math.round(i*(sources.length-1)/(MAX_SOURCES-1))]);
  }
  function delaysFor(sources,kind,powerful,originIndex){
    const origin=Number.isInteger(originIndex)&&originIndex>=0&&originIndex<49?originIndex:sources[0]?.index||0;
    const row=Math.floor(origin/7),col=origin%7;
    const distance=source=>{
      if(kind==='row')return Math.floor(source.index/7)===row?(source.index%7)*250:1500;
      if(kind==='comet')return Math.abs(Math.floor(source.index/7)-row)+Math.abs(source.index%7-col)*.16;
      if(kind==='blast')return Math.hypot(Math.floor(source.index/7)-row,source.index%7-col);
      return source.index;
    };
    const values=sources.map(distance),max=Math.max(1,...values);
    return new Map(sources.map((source,i)=>[source.index,kind==='row'?values[i]:powerful?Math.round(values[i]/max*200):0]));
  }
  function copyArt(art){
    const copy=art.cloneNode(true);copy.className='piece-art vfx-piece-copy';copy.removeAttribute?.('id');copy.setAttribute('aria-hidden','true');return copy;
  }
  function explosion(session,source,delay,powerful){
    const cluster=element('div','vfx-source');cluster.dataset.sourceIndex=String(source.index);
    css(cluster,'--vx',source.position.x+'px');css(cluster,'--vy',source.position.y+'px');
    css(cluster,'--size',Math.max(18,Math.min(110,source.position.width))+'px');css(cluster,'--tint',source.tint);css(cluster,'--delay',delay+'ms');
    const whole=element('div','vfx-whole');whole.appendChild(copyArt(source.art));cluster.appendChild(whole);
    cluster.appendChild(element('i','vfx-pop-flash'));cluster.appendChild(element('i','vfx-pop-ring'));
    for(let i=0;i<4;i++){
      const shard=element('i',`vfx-fragment vfx-shard vfx-shard-${i}`),angle=i*Math.PI/2+Math.PI*1.25;
      const distance=(powerful?55:37)+(source.index%3)*5;
      css(shard,'--dx',Math.cos(angle)*distance+'px');css(shard,'--dy',Math.sin(angle)*distance-12+'px');css(shard,'--turn',((i%2?1:-1)*(90+i*40))+'deg');
      shard.appendChild(copyArt(source.art));cluster.appendChild(shard);
    }
    for(let i=0;i<2;i++){
      const spark=element('i','vfx-fragment vfx-pop-spark'),direction=i?1:-1;
      css(spark,'--dx',direction*(35+(source.index%4)*5)+'px');css(spark,'--dy',(-30-i*13)+'px');css(spark,'--turn',direction*140+'deg');cluster.appendChild(spark);
    }
    session.group.appendChild(cluster);
  }
  function bezier(start,control,end,t){const u=1-t;return {x:u*u*start.x+2*u*t*control.x+t*t*end.x,y:u*u*start.y+2*u*t*control.y+t*t*end.y};}
  function makeFlight(session,start,end,{delay=0,duration=FLIGHT_MS,tint=COLORS[1],label='',ordinal=0,award=false}={}){
    const flight=element('div','vfx-flight'+(award?' vfx-award-flight':''));
    const bend=(ordinal%2?1:-1)*Math.min(115,42+Math.abs(end.x-start.x)*.18);
    const control={x:(start.x+end.x)/2+bend,y:Math.min(start.y,end.y)-Math.min(130,55+Math.abs(end.y-start.y)*.2)};
    for(const [name,t] of [['0',0],['20',.2],['45',.45],['70',.7],['88',.88],['100',1]]){
      const position=bezier(start,control,end,t);css(flight,'--x'+name,position.x+'px');css(flight,'--y'+name,position.y+'px');
    }
    css(flight,'--delay',delay+'ms');css(flight,'--flight-time',duration+'ms');css(flight,'--tint',tint);
    const orb=element('span','vfx-orb');flight.appendChild(orb);
    if(label){const number=element('span','vfx-flight-label');number.textContent=label;flight.appendChild(number);}
    if(document.createElementNS){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),trail=document.createElementNS('http://www.w3.org/2000/svg','path');
      svg.setAttribute('class','vfx-flight-trail');svg.setAttribute('aria-hidden','true');svg.setAttribute('width','100%');svg.setAttribute('height','100%');
      trail.setAttribute('d',`M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`);trail.setAttribute('pathLength','1');trail.setAttribute('class','vfx-trail');
      css(trail,'--delay',delay+'ms');css(trail,'--flight-time',duration+'ms');css(trail,'--tint',tint);svg.appendChild(trail);session.group.appendChild(svg);
    }
    session.group.appendChild(flight);return flight;
  }
  function completeAt(session,lastFlight,deadline,target){
    session.arrival=target||null;
    lastFlight?.addEventListener?.('animationend',event=>{
      if(event.target===lastFlight&&event.animationName==='vfx-flight-arc')session.finish('complete');
    });
    let completions=[];
    try{
      const owner=lastFlight||session.group;
      completions=(owner.getAnimations?.({subtree:!lastFlight})||[]).filter(animation=>{
        if(lastFlight&&animation.animationName&&animation.animationName!=='vfx-flight-arc')return false;
        const timing=animation.effect?.getComputedTiming?.()||animation.effect?.getTiming?.();
        return timing?.iterations!==Infinity&&(typeof timing?.endTime!=='number'||Number.isFinite(timing.endTime));
      }).map(animation=>animation.finished).filter(finished=>typeof finished?.then==='function');
    }catch{/* Missing or older animation APIs retain the timed fallback. */}
    if(completions.length){
      Promise.allSettled(completions).then(results=>session.finish(results.every(result=>result.status==='fulfilled')?'complete':'cancelled'));
      // A delayed first paint may outlive the nominal clock. Actual completion
      // wins, with a finite escape hatch for paused or broken animation APIs.
      session.later(()=>session.finish('timeout'),deadline+CSS_GRACE_MS);
    }else session.later(()=>session.finish('complete'),deadline+32);
  }
  function explodeCallback(callback,source){
    if(typeof callback!=='function'||source.tile.isConnected===false||String(source.tile.dataset?.index)!==String(source.index)||source.tile.dataset?.id!==source.id)return;
    try{callback(source.index);}catch{}
  }
  function pop(indices,options={}){
    options=options&&typeof options==='object'?options:{};
    let session=null;
    try{
      const sources=sourceNodes(indices);if(!sources.length)return immediate('no-sources');
      if(!motionAllowed(options.motion)){
        if(!document.hidden)sources.forEach(source=>explodeCallback(options.onExplode,source));
        return immediate(document.hidden?'hidden':'reduced-motion');
      }
      const kind=options.kind||null,powerful=!!options.powerful||kind==='row';
      const origin=Number.isInteger(options.originIndex)?options.originIndex:sources[0].index;
      const delays=delaysFor(sources,kind,powerful,origin),visible=sample(sources,kind==='row'?origin:null);
      session=begin('pop',visible.length);if(!session)return immediate('unavailable');
      const target=document.getElementById(options.targetId||'scoreValue'),destination=pointOf(target);
      const points=Number(options.points),label=Number.isFinite(points)&&points>0?'+'+Math.floor(points).toLocaleString('en-US'):'';
      const labelSource=visible.reduce((last,source)=>!last||delays.get(source.index)>=delays.get(last.index)?source:last,null);
      let deadline=0,lastFlight=null;
      const callbackGroups=new Map();
      sources.forEach(source=>{
        const delay=delays.get(source.index);
        if(typeof options.onExplode==='function'){
          if(!callbackGroups.has(delay))callbackGroups.set(delay,[]);
          callbackGroups.get(delay).push(source);
        }
        deadline=Math.max(deadline,delay+FRAGMENT_MS);
      });
      callbackGroups.forEach((group,delay)=>{
        const notify=()=>group.forEach(source=>{if(!session.finished)explodeCallback(options.onExplode,source);});
        if(delay)session.later(notify,delay);else notify();
      });
      if(session.finished)return session.promise;
      visible.forEach((source,i)=>{
        const delay=delays.get(source.index);explosion(session,source,delay,powerful);
        if(destination){
          const end=delay+FLIGHT_LEAD+FLIGHT_MS;
          const flight=makeFlight(session,source.position,destination,{delay:delay+FLIGHT_LEAD,tint:i%2?'#ddafff':'#ffe398',label:source===labelSource?label:'',ordinal:i});
          if(end>=deadline){lastFlight=flight;deadline=end;}
        }
      });
      completeAt(session,lastFlight,deadline,destination?target:null);return session.promise;
    }catch{if(session){session.finish('unavailable');return session.promise;}return immediate('unavailable');}
  }
  function awardPoint(options={}){
    options=options&&typeof options==='object'?options:{};
    if(!motionAllowed(options.motion))return immediate(document.hidden?'hidden':'reduced-motion');
    let session=null;
    try{
      const source=document.getElementById(options.sourceId),target=document.getElementById(options.targetId);
      if(!source||!target)return immediate('no-target');
      const requestedDelay=Number(options.startDelay),startDelay=Number.isFinite(requestedDelay)?Math.max(0,Math.min(1000,Math.floor(requestedDelay))):0;
      // Track the waiting phase too: page exit, replacement, and a new round
      // must settle it before any delayed particle can start.
      session=begin('award');if(!session)return immediate('unavailable');
      const launch=()=>{
        if(session.finished)return;
        try{
          if(!motionAllowed(options.motion)){session.finish(document.hidden?'hidden':'reduced-motion');return;}
          if(document.getElementById(options.sourceId)!==source||document.getElementById(options.targetId)!==target){session.finish('replaced');return;}
          const start=pointOf(source),end=pointOf(target);
          if(!start||!end){session.finish('no-target');return;}
          const flight=makeFlight(session,start,end,{duration:690,tint:'#ffe398',label:'+1',award:true});
          completeAt(session,flight,690,target);
        }catch{session.finish('unavailable');}
      };
      if(startDelay)session.later(launch,startDelay);else launch();
      return session.promise;
    }catch{if(session){session.finish('unavailable');return session.promise;}return immediate('unavailable');}
  }
  function clearCrown(){
    if(crownTimer!==null)clearTimeout(crownTimer);if(crownEnd!==null)clearTimeout(crownEnd);
    crownTimer=null;crownEnd=null;crownNode?.classList.remove('vfx-crown-hop');crownNode=null;
  }
  function idleAllowed(){
    const game=document.getElementById('game'),app=document.getElementById('app'),root=document.documentElement;
    return active&&motionAllowed()&&!!game&&!game.hidden&&!app?.inert&&!app?.hasAttribute?.('inert')&&!root?.classList.contains('gemma-combo-playing')&&!root?.classList.contains('power-cinematic-playing');
  }
  function scheduleCrown(){
    if(!active||!motionAllowed()||crownTimer!==null)return;
    crownTimer=setTimeout(()=>{
      crownTimer=null;
      if(idleAllowed()){
        let crowns=Array.from(document.querySelectorAll?.('#board .piece-art[data-type="3"]')||[]).filter(art=>{
          const tile=art.parentElement;return pointOf(art)&&tile&&!['clear','selected','hinted','special-new'].some(name=>tile.classList.contains(name));
        });
        if(crowns.length>1)crowns=crowns.filter(art=>art!==lastCrown);
        if(crowns.length){
          crownNode=crowns[Math.floor(Math.random()*crowns.length)];lastCrown=crownNode;crownNode.classList.add('vfx-crown-hop');
          const chosen=crownNode;
          crownEnd=setTimeout(()=>{chosen.classList.remove('vfx-crown-hop');if(crownNode===chosen)crownNode=null;crownEnd=null;},820);
        }
      }
      scheduleCrown();
    },2500+Math.random()*2500);
  }
  function syncIdle(){
    const enabled=active&&motionAllowed();
    document.documentElement?.classList.toggle('perk-vfx-idle',enabled);
    if(enabled)scheduleCrown();else clearCrown();
  }
  function configure(options={}){
    if(!options||typeof options!=='object')return;
    if(Object.prototype.hasOwnProperty.call(options,'active'))active=!!options.active;
    if(Object.prototype.hasOwnProperty.call(options,'motion'))configuredMotion=options.motion!==false;
    if(!motionAllowed())finishAll(document.hidden?'hidden':'reduced-motion');
    syncIdle();
  }
  function reset(){active=false;clearCrown();lastCrown=null;document.documentElement?.classList.remove('perk-vfx-idle');finishAll('reset');}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finishAll('hidden');syncIdle();});
  window.addEventListener('pagehide',()=>{clearCrown();document.documentElement?.classList.remove('perk-vfx-idle');finishAll('pagehide');});
  window.addEventListener('pageshow',syncIdle);
  window.addEventListener('resize',()=>finishAll('resize'));
  window.visualViewport?.addEventListener?.('resize',()=>finishAll('resize'));
  const preferenceChanged=()=>{if(!motionAllowed())finishAll('reduced-motion');syncIdle();};
  if(media?.addEventListener)media.addEventListener('change',preferenceChanged);else media?.addListener?.(preferenceChanged);
  window.PerkVFX=Object.freeze({configure,pop,awardPoint,reset});
})();

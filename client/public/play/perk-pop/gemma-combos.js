/* Gemma's long-form combo choreography. Visual only: game state is never read or changed. */
(() => {
  'use strict';
  const MIN_COMBO=4;
  const beat=(at,phase,pose,cue,name=phase)=>Object.freeze({at,phase,pose:String(pose),cue,name});
  const catalog=Object.freeze([
    {id:'starfall',title:'Starfall Pounce',tagline:'A tiny cat. A cosmic landing.',sheet:'a',cell:0,accent:'#ffcc77',sound:'combo_burst',duration:7600,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1000,'travel',1,'combo_swoosh','launch'),beat(2300,'travel','signature',null,'apex'),beat(3600,'travel',3,'combo_swoosh','dive'),beat(4450,'impact',4,'combo_burst','landing'),beat(5900,'recovery',5,'cheer','victory'),beat(6900,'exit',1,'combo_swoosh','flyaway')]},
    {id:'moonblade',title:'Moonblade Dash',tagline:'One blink. A thousand sparkles.',sheet:'a',cell:1,accent:'#8fe8ff',sound:'combo_swoosh',duration:6800,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(900,'travel',2,'combo_swoosh','vanish'),beat(1450,'travel',1,null,'crossing'),beat(2800,'travel','signature','combo_swoosh','return'),beat(3850,'impact',3,'combo_burst','slash'),beat(4900,'recovery',4,null,'brake'),beat(5650,'recovery',5,'meow','victory'),beat(6250,'exit',1,'combo_swoosh','flyaway')]},
    {id:'ascension',title:'Crystal Ascension',tagline:'Gemma has entered her final form.',sheet:'a',cell:2,accent:'#dab1ff',sound:'combo_burst',duration:8000,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1100,'travel','signature',null,'levitate'),beat(2300,'travel',2,'combo_swoosh','orbit'),beat(3600,'travel',3,'combo_magic','transform'),beat(4800,'impact','signature','combo_burst','release'),beat(6400,'recovery',5,'cheer','victory'),beat(7300,'exit',1,'combo_swoosh','flyaway')]},
    {id:'cartwheel',title:'Comet Cartwheel',tagline:'Style points? All of them.',sheet:'a',cell:3,accent:'#9fffe0',sound:'combo_swoosh',duration:7000,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(800,'travel',1,'combo_swoosh','launch'),beat(1600,'travel',2,null,'roll'),beat(2700,'travel','signature','combo_swoosh','inversion'),beat(3500,'travel',2,null,'second-roll'),beat(4400,'impact',4,'combo_burst','landing'),beat(5500,'recovery',5,'cheer','victory'),beat(6300,'exit',1,'combo_swoosh','flyaway')]},
    {id:'thunder',title:'Thunder Paw',tagline:'Small paws. Legendary power.',sheet:'a',cell:4,accent:'#ffe78d',sound:'combo_burst',duration:7200,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1000,'anticipation','signature',null,'charge'),beat(2300,'travel',1,'combo_swoosh','approach'),beat(3400,'travel',3,null,'strike'),beat(4050,'impact','signature','combo_burst','thunder'),beat(4900,'impact',4,null,'aftershock'),beat(5700,'recovery',5,'cheer','victory'),beat(6500,'exit',1,'combo_swoosh','flyaway')]},
    {id:'sakura',title:'Sakura Spin',tagline:'A perfect little petal storm.',sheet:'a',cell:5,accent:'#ffb0d9',sound:'combo_magic',duration:7800,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(900,'travel','signature',null,'gather'),beat(2100,'travel',2,'combo_swoosh','orbit'),beat(3350,'travel','signature','combo_magic','twirl'),beat(4700,'impact',3,'combo_burst','bloom'),beat(6000,'recovery',5,'cheer','victory'),beat(7050,'exit',1,'combo_swoosh','flyaway')]},
    {id:'roar',title:'Cosmic Roar',tagline:'Hear the mightiest little meow.',sheet:'b',cell:0,accent:'#f4a6ff',sound:'combo_magic',duration:7200,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1100,'anticipation','signature',null,'inhale'),beat(2400,'travel',1,'combo_swoosh','approach'),beat(3350,'impact',3,'combo_burst','first-roar'),beat(4250,'impact','signature','meow','echo'),beat(5700,'recovery',5,'cheer','victory'),beat(6400,'exit',1,'combo_swoosh','flyaway')]},
    {id:'bubble',title:'Bubble Orbit',tagline:'Gravity can take a break.',sheet:'b',cell:1,accent:'#9aeaff',sound:'combo_magic',duration:7600,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1000,'travel','signature',null,'encase'),beat(2100,'travel',2,'combo_swoosh','orbit'),beat(3200,'travel','signature',null,'weave'),beat(4700,'impact',3,'combo_magic','burst'),beat(5500,'recovery',4,null,'landing'),beat(6200,'recovery',5,'meow','victory'),beat(7000,'exit',1,'combo_swoosh','flyaway')]},
    {id:'meteor',title:'Meteor Board',tagline:'Catch a wave of stardust.',sheet:'b',cell:2,accent:'#ffbc86',sound:'combo_swoosh',duration:7400,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(900,'travel',1,'combo_swoosh','launch'),beat(1800,'travel','signature',null,'surf'),beat(3300,'travel','signature','combo_swoosh','bank'),beat(4200,'travel',2,null,'trick'),beat(5100,'impact',4,'combo_burst','landing'),beat(6000,'recovery',5,'cheer','victory'),beat(6800,'exit',1,'combo_swoosh','flyaway')]},
    {id:'finale',title:'Royal Finale',tagline:'Long live the combo queen.',sheet:'b',cell:3,accent:'#ffe3a8',sound:'combo_burst',duration:8000,timeline:[beat(0,'anticipation',0,'combo_magic','windup'),beat(1100,'travel','signature',null,'rise'),beat(2300,'travel',2,'combo_swoosh','orbit'),beat(3600,'travel','signature','combo_magic','crown'),beat(4900,'impact',3,'combo_burst','coronation'),beat(6200,'recovery',5,'cheer','victory'),beat(7350,'exit',1,'combo_swoosh','flyaway')]}
  ].map(entry=>Object.freeze({...entry,timeline:Object.freeze(entry.timeline)})));
  const byId=new Map(catalog.map(entry=>[entry.id,entry]));
  let bag=[],lastPick=null,active=null;

  function shuffled(values){
    const copy=values.slice();
    for(let i=copy.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}
    return copy;
  }
  function pick({seen=[],lastId=null}={}){
    const known=new Set(Array.isArray(seen)?seen.filter(id=>byId.has(id)):[]);
    const unseen=catalog.filter(entry=>!known.has(entry.id)),pool=unseen.length?unseen:catalog;
    const allowed=new Set(pool.map(entry=>entry.id));bag=bag.filter(id=>allowed.has(id));
    if(!bag.length)bag=shuffled([...allowed]);
    const avoid=byId.has(lastId)?lastId:lastPick;let index=bag.findIndex(id=>id!==avoid);
    if(index<0&&pool.length>1){bag=shuffled([...allowed].filter(id=>id!==avoid));index=0;}
    lastPick=bag.splice(Math.max(0,index),1)[0];return byId.get(lastPick);
  }
  function motionAllowed(choice){
    if(choice===false)return false;
    try{return !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;}catch{return false;}
  }
  function sprite(entry,extra=''){
    return `<span class="gc-sprite gc-sheet-${entry.sheet} gc-cell-${entry.cell} ${extra}" aria-hidden="true"></span>`;
  }
  function pieces(name,count,content=''){
    return Array.from({length:count},(_,i)=>`<i class="${name}" style="--i:${i}" aria-hidden="true">${content}</i>`).join('');
  }
  function signature(entry){
    switch(entry.id){
      case 'starfall':return '<div class="gc-star-tail"></div><div class="gc-star-portal"></div><div class="gc-star-crater"></div>'+pieces('gc-star-debris',12)+pieces('gc-ground-ring',3);
      case 'moonblade':return '<div class="gc-moon-disc"></div><div class="gc-dash-line gc-dash-first"></div><div class="gc-dash-line gc-dash-return"></div><div class="gc-cross-slash gc-cross-a"></div><div class="gc-cross-slash gc-cross-b"></div>'+pieces('gc-ninja-spark',10)+sprite(entry,'gc-afterimage gc-afterimage-a')+sprite(entry,'gc-afterimage gc-afterimage-b');
      case 'ascension':return '<div class="gc-ascension-sigil"></div><div class="gc-rise-column"></div><div class="gc-transform-shell"></div>'+pieces('gc-orbit-crystal',9)+pieces('gc-ascend-wave',3);
      case 'cartwheel':return '<div class="gc-cartwheel-arc gc-cartwheel-arc-a"></div><div class="gc-cartwheel-arc gc-cartwheel-arc-b"></div>'+pieces('gc-cartwheel-star',12,'✦')+'<div class="gc-bounce-ring"></div>'+sprite(entry,'gc-roll-echo gc-roll-echo-a')+sprite(entry,'gc-roll-echo gc-roll-echo-b');
      case 'thunder':return '<div class="gc-thunder-charge"></div><div class="gc-thunder-beam"></div><div class="gc-thunder-fork gc-thunder-left"></div><div class="gc-thunder-fork gc-thunder-right"></div><div class="gc-electric-burst"></div>'+pieces('gc-electric-shard',12);
      case 'sakura':return '<div class="gc-sakura-vortex"></div><div class="gc-petal-ribbon gc-petal-ribbon-a"></div><div class="gc-petal-ribbon gc-petal-ribbon-b"></div>'+pieces('gc-sakura-petal',22)+'<div class="gc-flower-bloom"></div>';
      case 'roar':return '<div class="gc-breath-core"></div>'+pieces('gc-voice-wave',4)+'<div class="gc-roar-word">MEOW!</div><div class="gc-roar-echo-word">...meow.</div>'+pieces('gc-voice-spark',8);
      case 'bubble':return '<div class="gc-large-bubble"></div><div class="gc-orbit-loop gc-orbit-loop-a"></div><div class="gc-orbit-loop gc-orbit-loop-b"></div>'+pieces('gc-bubble-satellite',12)+'<div class="gc-bubble-release"></div>'+pieces('gc-bubble-sparkle',8,'✧');
      case 'meteor':return '<div class="gc-surf-rail gc-surf-rail-a"></div><div class="gc-surf-rail gc-surf-rail-b"></div><div class="gc-surf-tail"></div><div class="gc-small-planet"></div>'+pieces('gc-meteor-streak',10)+'<div class="gc-surf-splash"></div>';
      case 'finale':return '<div class="gc-crown-rays"></div><div class="gc-royal-arch"></div><div class="gc-coronation-crown">♛</div><div class="gc-royal-orbit"></div>'+pieces('gc-royal-jewel',18)+'<div class="gc-royal-pulse"></div>';
      default:return '';
    }
  }
  function ensureStage(){
    let stage=document.getElementById('gemmaComboStage');
    if(!stage&&document.body){stage=document.createElement('div');stage.id='gemmaComboStage';document.body.appendChild(stage);}
    if(stage)stage.classList.add('gemma-combo-stage');return stage;
  }
  function setWorldFocus(scene){
    const width=window.innerWidth||document.documentElement?.clientWidth||390;
    const height=window.innerHeight||document.documentElement?.clientHeight||844;
    let x=width/2,y=height*.48;
    try{
      const rect=document.getElementById('boardWrap')?.getBoundingClientRect?.();
      if(rect&&rect.width>0&&rect.height>0&&rect.left<width&&rect.top<height&&rect.right>0&&rect.bottom>0){x=rect.left+rect.width/2;y=rect.top+rect.height/2;}
    }catch{/* Gallery previews can use the center of the visible world. */}
    scene.style.setProperty('--gc-focus-x',Math.max(60,Math.min(width-60,x))+'px');
    scene.style.setProperty('--gc-focus-y',Math.max(80,Math.min(height-90,y))+'px');
  }
  function reset(reason='reset'){active?.finish(reason);}
  function restoreFocus(previous){
    const available=target=>{
      if(!target?.isConnected||target===document.body||target===document.documentElement||target.disabled||typeof target.focus!=='function')return false;
      for(let node=target;node;node=node.parentElement)if(node.hidden||node.inert)return false;
      return !target.closest?.('[hidden], [inert]');
    };
    const modal=document.getElementById('modalLayer'),modalOpen=available(modal);
    const candidates=[];
    if(!modalOpen||modal.contains?.(previous))candidates.push(previous);
    if(modalOpen)candidates.push(document.getElementById('dialog'),modal.querySelector?.('button:not([disabled]):not([hidden]),[href],[tabindex="0"]'));
    else candidates.push(document.querySelector?.('#board .tile[tabindex="0"]'),document.getElementById('pauseButton'),document.getElementById('playButton'));
    for(const target of candidates){
      if(!available(target))continue;
      try{target.focus({preventScroll:true});if(document.activeElement===target)return;}catch{/* Focus is optional; try the next available control. */}
    }
  }

  function play(id,{combo=MIN_COMBO,motion=true,discovered=false,onCue=null,onImpact=null}={}){
    const entry=byId.get(id);
    if(!entry)return Promise.resolve({id:null,reason:'unknown'});
    const numeric=Number(combo);
    if(!Number.isFinite(numeric)||numeric<MIN_COMBO)return Promise.resolve({id,reason:'below-threshold'});
    const count=Math.min(99,Math.floor(numeric));
    reset();
    if(document.hidden)return Promise.resolve({id,reason:'hidden'});
    const stage=ensureStage();if(!stage)return Promise.resolve({id,reason:'unavailable'});
    const move=motionAllowed(motion),previousFocus=document.activeElement;
    const inertRoots=['app','modalLayer'].map(name=>document.getElementById(name)).filter(root=>root&&!root.contains?.(stage)).map(root=>({root,inert:!!root.inert}));
    const scene=document.createElement('div');scene.className=`gc-scene gc-${id}${move?'':' gc-still'}`;
    scene.style.setProperty('--gc-accent',entry.accent);scene.style.setProperty('--gc-time',entry.duration+'ms');setWorldFocus(scene);
    scene.innerHTML=`<div class="gc-world-shade"></div><div class="gc-speed-field"></div><div class="gc-contact-shadow"></div><div class="gc-action-field" aria-hidden="true">${signature(entry)}</div><div class="gc-live-combo">${count}<span>× COMBO</span></div><div class="gc-move-name">${entry.title}</div>${discovered?'<div class="gc-discovery-note">NEW MOVE DISCOVERED</div>':''}`;
    const actor=document.createElement('div');actor.className='gc-actor';actor.setAttribute('aria-hidden','true');
    actor.innerHTML=Array.from({length:6},(_,i)=>`<span class="gc-motion-sprite gc-cell-${i} gc-pose gc-pose-${i}"></span>`).join('')+sprite(entry,'gc-pose gc-pose-signature');
    scene.appendChild(actor);
    const skip=document.createElement('button');skip.type='button';skip.className='gc-skip';skip.textContent='Skip animation';skip.setAttribute('aria-label','Skip Gemma combo animation');
    stage.replaceChildren(scene,skip);stage.hidden=false;stage.setAttribute('aria-hidden','false');stage.setAttribute('role','dialog');stage.setAttribute('aria-modal','true');stage.setAttribute('aria-label',`${entry.title}. ${count} times combo.`);
    inertRoots.forEach(({root})=>{root.inert=true;});document.documentElement?.classList.add('gemma-combo-playing');document.documentElement?.setAttribute('data-gemma-combo',id);

    return new Promise(resolve=>{
      let settled=false,nominalReached=false,cssDone=true,impactFired=false;
      const timers=new Set(),stops=new Set(),resizeTargets=[],session={finish,skip};
      function later(callback,delay){if(settled||active!==session)return;const timer=setTimeout(()=>{timers.delete(timer);if(!settled&&active===session)callback();},delay);timers.add(timer);}
      function reanchor(){if(!settled&&active===session&&!document.hidden)setWorldFocus(scene);}
      function watchResize(target){
        if(!target||resizeTargets.includes(target)||typeof target.addEventListener!=='function'||typeof target.removeEventListener!=='function')return;
        try{target.addEventListener('resize',reanchor,{passive:true});resizeTargets.push(target);}catch{/* Resize support is optional. */}
      }
      function finish(reason='complete'){
        if(settled)return;settled=true;timers.forEach(clearTimeout);timers.clear();
        resizeTargets.forEach(target=>{try{target.removeEventListener('resize',reanchor);}catch{/* An optional viewport API must not block cleanup. */}});resizeTargets.length=0;
        stops.forEach(stop=>{try{stop();}catch{/* Cosmetic audio cleanup cannot strand the game. */}});stops.clear();
        if(active===session){
          active=null;stage.replaceChildren();stage.hidden=true;stage.setAttribute('aria-hidden','true');stage.removeAttribute('aria-modal');
          inertRoots.forEach(({root,inert})=>{root.inert=inert;});
          document.documentElement?.classList.remove('gemma-combo-playing');document.documentElement?.classList.remove('gemma-combo-impact');document.documentElement?.removeAttribute('data-gemma-combo');
          if(!document.hidden&&reason!=='pagehide')restoreFocus(previousFocus);
        }
        resolve({id,reason,reduced:!move,impactFired});
      }
      function triggerImpact(){
        if(impactFired||settled||active!==session)return;
        impactFired=true;
        if(typeof onImpact==='function'){
          try{Promise.resolve(onImpact()).catch(()=>{});}catch{/* A cosmetic impact cannot strand the scene. */}
        }
      }
      function enter(step){
        if(settled||active!==session)return;
        scene.setAttribute('data-phase',step.phase);scene.setAttribute('data-beat',step.name);actor.setAttribute('data-pose',step.pose);
        if(step.phase==='impact')document.documentElement?.classList.add('gemma-combo-impact');else document.documentElement?.classList.remove('gemma-combo-impact');
        if(step.phase==='impact')triggerImpact();
        if(move&&step.cue&&typeof onCue==='function'&&!document.hidden&&!settled&&active===session){try{const stop=onCue(step.cue);if(typeof stop==='function'){if(settled||active!==session)stop();else stops.add(stop);}}catch{/* Audio is optional. */}}
      }
      function maybeComplete(){if(nominalReached&&cssDone)finish();}
      active=session;watchResize(window);watchResize(window.visualViewport);
      skip.addEventListener('click',()=>finish('skip'),{once:true});skip.focus?.({preventScroll:true});
      if(!move){triggerImpact();enter({phase:'recovery',name:'still',pose:'5'});later(()=>finish(),260);return;}
      enter(entry.timeline[0]);entry.timeline.slice(1).forEach(step=>later(()=>enter(step),step.at));
      let completions=[];
      try{completions=(scene.getAnimations?.({subtree:true})||[]).map(animation=>animation.finished).filter(done=>typeof done?.then==='function');}catch{/* The timeline itself still provides the complete choreography. */}
      cssDone=completions.length===0;
      later(()=>{nominalReached=true;maybeComplete();},entry.duration);
      later(()=>finish('timeout'),entry.duration+1200);
      if(completions.length)Promise.allSettled(completions).then(()=>{if(settled||active!==session)return;cssDone=true;maybeComplete();});
    });
  }
  document.addEventListener('keydown',event=>{
    if(!active)return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation?.();active.finish('skip');}
    else if(event.key==='Tab'){event.preventDefault();event.stopPropagation?.();active.skip.focus?.({preventScroll:true});}
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)active?.finish('hidden');});
  window.addEventListener('pagehide',()=>active?.finish('pagehide'));
  window.GemmaCombo=Object.freeze({MIN_COMBO,catalog,pick,play,reset});
})();

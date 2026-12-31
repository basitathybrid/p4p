/* Perk Pop power choreography. The app owns tile removal and score changes. */
(() => {
  'use strict';
  const beat=(at,phase,name,cue)=>Object.freeze({at,phase,name,cue});
  const CAST=Object.freeze(Object.fromEntries(Object.entries({
    blast:{title:'STARDUST BLAST',character:'LUMA THE STAR FAIRY',sprite:0,accent:'#ffe5a1',duration:5600,impactAt:3200,timeline:[beat(0,'arrival','entrance','combo_swoosh'),beat(600,'anticipation','gather','combo_magic'),beat(1500,'travel','orb','power'),beat(2350,'attack','cast','combo_swoosh'),beat(3200,'impact','blast','combo_burst'),beat(3950,'recovery','sparkle','cheer'),beat(4850,'exit','goodbye','combo_swoosh')]},
    color:{title:'PRISM PARADE',character:'IRIS THE CRYSTAL BUTTERFLY',sprite:1,accent:'#d1b3ff',duration:5800,impactAt:3400,timeline:[beat(0,'arrival','entrance','combo_swoosh'),beat(650,'anticipation','flutter','combo_magic'),beat(1450,'travel','loop','combo_swoosh'),beat(2450,'attack','prism','power'),beat(3400,'impact','sweep','combo_magic'),beat(4250,'recovery','rainbow','cheer'),beat(5150,'exit','goodbye','combo_swoosh')]},
    shuffle:{title:'MIDNIGHT MIX',character:'ORION THE WIZARD OWL',sprite:2,accent:'#9beaff',duration:5600,impactAt:3300,timeline:[beat(0,'arrival','entrance','combo_swoosh'),beat(650,'anticipation','read','combo_magic'),beat(1400,'travel','conjure','power'),beat(2350,'attack','spiral','combo_swoosh'),beat(3300,'impact','switch','combo_magic'),beat(4100,'recovery','settle','cheer'),beat(4900,'exit','goodbye','combo_swoosh')]},
    row:{title:'GEMMA’S GRAND DRIVE',character:'GEMMA THE ROW RIDER',sprite:3,accent:'#ffdf91',duration:6000,impactAt:2700,tileStagger:250,timeline:[beat(0,'arrival','entrance','power'),beat(650,'anticipation','rev','combo_magic'),beat(1550,'travel','roll','combo_swoosh'),beat(2450,'attack','accelerate','power'),beat(2700,'impact','row-sweep','combo_burst'),beat(3500,'impact','full-speed',null),beat(4300,'recovery','burnout','cheer'),beat(5200,'exit','goodbye','combo_swoosh')]},
    comet:{title:'COMET CROSS',character:'NOVA THE STAR PHOENIX',sprite:4,accent:'#ffbbdf',duration:5800,impactAt:3350,timeline:[beat(0,'arrival','entrance','combo_swoosh'),beat(700,'anticipation','flare','combo_magic'),beat(1650,'travel','ascend','power'),beat(2500,'attack','dive','combo_swoosh'),beat(3350,'impact','cross','combo_burst'),beat(4250,'recovery','feathers','cheer'),beat(5050,'exit','goodbye','combo_swoosh')]}
  }).map(([kind,data])=>[kind,Object.freeze({...data,timeline:Object.freeze(data.timeline)})])));
  let active=null;
  const looseAnimations=new Set();
  function shouldMove(choice){
    if(choice===false)return false;
    try{return !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;}catch{return false;}
  }
  function safeAnimate(target,frames,options){
    try{
      const animation=target?.animate?.(frames,options);if(!animation)return;
      looseAnimations.add(animation);
      Promise.resolve(animation.finished).then(()=>looseAnimations.delete(animation),()=>looseAnimations.delete(animation));
    }catch{/* Decorative motion is optional. */}
  }
  function reset(reason='reset'){
    active?.finish(reason);
    looseAnimations.forEach(animation=>{try{animation.cancel?.();}catch{/* Already finished. */}});looseAnimations.clear();
  }
  function restoreFocus(previous,index){
    const available=target=>{
      if(!target?.isConnected||target===document.body||target===document.documentElement||target.disabled||typeof target.focus!=='function')return false;
      for(let node=target;node;node=node.parentElement)if(node.hidden||node.inert)return false;
      return !target.closest?.('[hidden], [inert]');
    };
    const modal=document.getElementById('modalLayer'),modalOpen=available(modal);
    const candidates=[];
    if(!modalOpen||modal.contains?.(previous))candidates.push(previous);
    if(modalOpen)candidates.push(document.getElementById('dialog'),modal.querySelector?.('button:not([disabled]):not([hidden]),[href],[tabindex="0"]'));
    else candidates.push(document.querySelector?.(`#board .tile[data-index="${index}"]`),document.querySelector?.('#board .tile[tabindex="0"]'),document.getElementById('pauseButton'),document.getElementById('playButton'));
    for(const target of candidates){
      if(!available(target))continue;
      try{target.focus({preventScroll:true});if(document.activeElement===target)return;}catch{/* Focus is optional; try the next available control. */}
    }
  }
  function ensureStage(){
    if(!document.body)return null;
    let stage=document.getElementById('powerCinematicStage');
    if(!stage){stage=document.createElement('div');stage.id='powerCinematicStage';}
    if(stage.parentElement!==document.body)document.body.appendChild(stage);
    stage.classList.add('power-cinematic-stage');return stage;
  }
  function pieces(name,count,content=''){
    return Array.from({length:count},(_,i)=>`<i class="${name}" style="--i:${i};--j:${i%7};--k:${Math.floor(i/7)};--sign:${i%2?1:-1}" aria-hidden="true">${content}</i>`).join('');
  }
  const sprite=(cell,extra='')=>`<span class="pc-sprite pc-cast-${cell} ${extra}" aria-hidden="true"></span>`;
  function actorMarkup(kind,data){
    if(kind==='row')return `<div class="pc-vehicle">${sprite(data.sprite,'pc-car-body')}<i class="pc-wheel pc-wheel-front"></i><i class="pc-wheel pc-wheel-back"></i><i class="pc-headlight"></i><i class="pc-car-glint"></i></div>`;
    return `<div class="pc-puppet">${sprite(data.sprite,'pc-body')}${sprite(data.sprite,'pc-wing pc-wing-left')}${sprite(data.sprite,'pc-wing pc-wing-right')}<i class="pc-cast-glint"></i></div>`;
  }
  function effects(kind){
    switch(kind){
      case 'blast':return '<div class="pc-fairy-sigil"></div><div class="pc-fairy-ribbon"></div><div class="pc-fairy-orb"></div><div class="pc-orb-core"></div>'+pieces('pc-blast-wave',3)+pieces('pc-fairy-dust',18,'✦');
      case 'color':return '<div class="pc-prism-halo"></div><div class="pc-crystal-prism"></div><div class="pc-prism-ray"></div>'+pieces('pc-spectrum',6)+pieces('pc-color-shard',18)+sprite(1,'pc-butterfly-echo pc-butterfly-echo-a')+sprite(1,'pc-butterfly-echo pc-butterfly-echo-b');
      case 'shuffle':return '<div class="pc-spellbook"><i class="pc-book-page pc-book-left">✧<br>☾<br>✦</i><i class="pc-book-page pc-book-right">✦<br>✧<br>☾</i></div><div class="pc-owl-sigil"></div><div class="pc-vortex pc-vortex-a"></div><div class="pc-vortex pc-vortex-b"></div>'+pieces('pc-orbit-tile',14)+pieces('pc-swap-thread',7)+pieces('pc-return-spark',10,'✧');
      case 'row':return '<div class="pc-row-road"></div><div class="pc-road-glint"></div><div class="pc-drive-sweep"></div><div class="pc-finish-flag"></div>'+pieces('pc-exhaust',8)+pieces('pc-road-spark',18);
      case 'comet':return '<div class="pc-phoenix-halo"></div><div class="pc-nova-tail"></div><div class="pc-cross-row"></div><div class="pc-cross-column"></div>'+sprite(4,'pc-nova-echo pc-nova-echo-a')+sprite(4,'pc-nova-echo pc-nova-echo-b')+pieces('pc-nova-feather',18)+pieces('pc-cross-wave',3);
      default:return '';
    }
  }
  function reanchor(scene,index){
    const viewport=window.visualViewport,width=viewport?.width||window.innerWidth||390,height=viewport?.height||window.innerHeight||844;
    const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,row=Math.floor(index/7),column=index%7;
    let rect=null;
    for(const id of ['board','boardWrap']){
      try{const candidate=document.getElementById(id)?.getBoundingClientRect?.();if(candidate&&candidate.width>0&&candidate.height>0){rect=candidate;break;}}catch{/* Use the viewport-centered preview fallback. */}
    }
    const side=Math.min(width*.78,height*.55,430);
    if(!rect)rect={left:left+(width-side)/2,top:top+height*.46-side/2,width:side,height:side};
    const centerX=rect.left+rect.width/2,centerY=rect.top+rect.height/2;
    let targetX=rect.left+(column+.5)*rect.width/7,targetY=rect.top+(row+.5)*rect.height/7;
    try{const tile=document.querySelector?.(`#board .tile[data-index="${index}"]`)?.getBoundingClientRect?.();if(tile&&tile.width>0&&tile.height>0){targetX=tile.left+tile.width/2;targetY=tile.top+tile.height/2;}}catch{/* Regular grid coordinates are adequate if a tile is absent. */}
    const values={'--pc-target-x':targetX,'--pc-target-y':targetY,'--pc-center-x':centerX,'--pc-center-y':centerY,'--pc-board-left':rect.left,'--pc-board-right':rect.left+rect.width,'--pc-board-top':rect.top,'--pc-board-bottom':rect.top+rect.height,'--pc-board-w':rect.width,'--pc-board-h':rect.height,'--pc-cell':rect.height/7,'--pc-cell-x':rect.width/7,'--pc-view-w':width,'--pc-view-h':height,'--pc-lift':Math.min(height*.23,190),'--pc-prelude-y':centerY-targetY,'--pc-drive-start':left-270,'--pc-drive-wait':Math.max(left+30,rect.left-35),'--pc-drive-end':left+width+270};
    Object.entries(values).forEach(([name,value])=>scene.style.setProperty(name,value+'px'));
  }
  function playPower(kind,index,{motion=true,onImpact=null,onCue=null}={}){
    const data=CAST[kind];if(!data)return Promise.resolve({kind:null,reason:'unknown',impacted:false});
    reset();if(document.hidden)return Promise.resolve({kind,reason:'hidden',impacted:false});
    const stage=ensureStage();if(!stage)return Promise.resolve({kind,reason:'unavailable',impacted:false});
    const numeric=Number(index),target=kind==='shuffle'||index==null||!Number.isFinite(numeric)?24:Math.max(0,Math.min(48,Math.floor(numeric)));
    const move=shouldMove(motion),previousFocus=document.activeElement;
    const inertRoots=['app','modalLayer'].map(id=>document.getElementById(id)).filter(root=>root&&!root.contains?.(stage)).map(root=>({root,inert:!!root.inert}));
    const scene=document.createElement('div');scene.className=`pc-scene pc-${kind}${move?'':' pc-still'}`;
    scene.style.setProperty('--pc-time',data.duration+'ms');scene.style.setProperty('--pc-accent',data.accent);reanchor(scene,target);
    scene.innerHTML=`<div class="pc-world-shade"></div><div class="pc-speed-ribbons"></div><div class="pc-target-ring"></div><div class="pc-effects" aria-hidden="true">${effects(kind)}</div><div class="pc-cast-name">${data.character}</div><div class="pc-move-name">${data.title}</div>`;
    const actor=document.createElement('div');actor.className='pc-actor';actor.setAttribute('aria-hidden','true');actor.innerHTML=actorMarkup(kind,data);scene.appendChild(actor);
    const skip=document.createElement('button');skip.type='button';skip.className='pc-skip';skip.textContent='Skip animation';skip.setAttribute('aria-label','Skip powerup animation');
    stage.replaceChildren(scene,skip);stage.hidden=false;stage.setAttribute('role','dialog');stage.setAttribute('aria-hidden','false');stage.setAttribute('aria-modal','true');stage.setAttribute('aria-label',`${data.character}. ${data.title}.`);
    inertRoots.forEach(({root})=>{root.inert=true;});document.documentElement?.classList.add('power-cinematic-playing');document.documentElement?.setAttribute('data-power-cinematic',kind);
    return new Promise(resolve=>{
      let settled=false,impacted=false,nominalReached=false,cssDone=true;
      const timers=new Set(),stops=new Set(),listeners=[],session={finish};
      function later(callback,delay){if(settled||active!==session)return;const timer=setTimeout(()=>{timers.delete(timer);if(!settled&&active===session)callback();},delay);timers.add(timer);}
      function listen(target,type,handler,options){if(!target?.addEventListener)return;target.addEventListener(type,handler,options);listeners.push(()=>target.removeEventListener?.(type,handler,options));}
      function stopSafely(stop){try{stop();}catch{/* Audio cleanup cannot hold the board. */}}
      function finish(reason='complete'){
        if(settled)return;settled=true;timers.forEach(clearTimeout);timers.clear();listeners.forEach(remove=>remove());listeners.length=0;
        stops.forEach(stopSafely);stops.clear();
        if(active===session){
          active=null;stage.replaceChildren();stage.hidden=true;stage.setAttribute('aria-hidden','true');stage.removeAttribute('aria-modal');
          inertRoots.forEach(({root,inert})=>{root.inert=inert;});
          document.documentElement?.classList.remove('power-cinematic-playing');document.documentElement?.classList.remove('power-cinematic-impact');document.documentElement?.removeAttribute('data-power-cinematic');
          if(!document.hidden&&reason!=='pagehide')restoreFocus(previousFocus,target);
        }
        resolve({kind,reason,impacted,reduced:!move});
      }
      function cue(key){
        if(!move||!key||settled||active!==session||document.hidden||typeof onCue!=='function')return;
        try{const stop=onCue(key);if(typeof stop==='function'){if(settled||active!==session)stopSafely(stop);else stops.add(stop);}}catch{/* Audio is optional. */}
      }
      function fireImpact(){
        if(impacted||settled||active!==session)return;impacted=true;
        if(typeof onImpact==='function'){try{Promise.resolve(onImpact({kind,index:target,row:Math.floor(target/7),column:target%7,tileStagger:data.tileStagger||0})).catch(()=>{});}catch{/* The app's guarded fallback owns recovery. */}}
      }
      function enter(step){
        if(settled||active!==session)return;scene.setAttribute('data-phase',step.phase);scene.setAttribute('data-beat',step.name);
        if(move&&step.phase==='impact')document.documentElement?.classList.add('power-cinematic-impact');else document.documentElement?.classList.remove('power-cinematic-impact');
        cue(step.cue);if(step.phase==='impact')fireImpact();
      }
      function maybeComplete(){if(nominalReached&&cssDone)finish();}
      active=session;
      listen(skip,'click',()=>finish('skip'),{once:true});
      listen(document,'keydown',event=>{if(active!==session)return;if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation?.();finish('skip');}else if(event.key==='Tab'){event.preventDefault();event.stopPropagation?.();skip.focus?.({preventScroll:true});}},true);
      listen(document,'visibilitychange',()=>{if(document.hidden)finish('hidden');});listen(window,'pagehide',()=>finish('pagehide'));
      const anchor=()=>{if(!settled&&active===session)reanchor(scene,target);};
      listen(window,'resize',anchor,{passive:true});listen(window,'scroll',anchor,{passive:true,capture:true});
      listen(window.visualViewport,'resize',anchor,{passive:true});listen(window.visualViewport,'scroll',anchor,{passive:true});
      skip.focus?.({preventScroll:true});
      if(!move){enter({phase:'impact',name:'still'});later(()=>finish(),240);return;}
      enter(data.timeline[0]);data.timeline.slice(1).forEach(step=>later(()=>enter(step),step.at));
      let completions=[];
      try{completions=(scene.getAnimations?.({subtree:true})||[]).map(animation=>animation.finished).filter(done=>typeof done?.then==='function');}catch{/* The timed story remains complete on older browsers. */}
      cssDone=completions.length===0;
      later(()=>{nominalReached=true;maybeComplete();},data.duration);later(()=>finish('timeout'),data.duration+1200);
      if(completions.length)Promise.allSettled(completions).then(()=>{if(settled||active!==session)return;cssDone=true;maybeComplete();});
    });
  }
  function entrance({motion=true}={}){
    if(!shouldMove(motion))return;
    safeAnimate(document.getElementById('boardWrap'),[{transform:'translateY(18px) scale(.94)',opacity:.2},{transform:'translateY(0) scale(1)',opacity:1}],{duration:650,easing:'cubic-bezier(.18,.85,.2,1)'});
    document.querySelectorAll('#board .tile').forEach((tile,i)=>safeAnimate(tile,[{opacity:0,transform:'translateY(-16px) scale(.6)'},{opacity:1,transform:'translateY(0) scale(1.04)'},{opacity:1,transform:'scale(1)'}],{duration:420,delay:(Math.floor(i/7)+i%7)*22,fill:'backwards',easing:'cubic-bezier(.18,.85,.2,1)'}));
  }
  function impact(combo,{motion=true}={}){
    if(!shouldMove(motion)||combo<3)return;
    safeAnimate(document.getElementById('boardWrap'),[{transform:'translateX(0)'},{transform:'translateX(-3px)'},{transform:'translateX(3px)'},{transform:'translateX(0)'}],{duration:190,easing:'ease-out'});
  }
  window.PerkFX=Object.freeze({playPower,entrance,impact,reset,CAST});
})();

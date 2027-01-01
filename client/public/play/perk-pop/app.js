/* Perk Pop · Play4Perks · Cloud Gemma. Scores and boosters stay inside this game. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const STORE = 'p4p.perk-pop.v1';
  const COMPLETION_STORE = STORE+'.completed.';
  const NAMES = ['Gemma’s Garden','Velvet Wishes','Crystal Cove','Starlight Stroll','The Secret Stash','Lavender Lane','Golden Hour','Moonlit Mischief','Cloud Nine','Diamond Dreams','The Grand Reveal','Gemma’s Grand Finale'];
  const PIECES = ['cyan diamond','gold star','purple gift','pink crown','green lightning bolt'];
  const COMBO_IDS = ['starfall','moonblade','ascension','cartwheel','thunder','sakura','roar','bubble','meteor','finale'];
  const CELEBRATION_MIN_COMBO = 4;
  const BOOSTERS = {blast:{name:'BLAST',icon:'i-blast',help:'Luma blasts a 3 × 3 area. Tap its center.'},color:{name:'COLOR POP',icon:'piece-5',help:'Iris clears every piece of one color. Tap that color.'},shuffle:{name:'SHUFFLE',icon:'i-shuffle',help:'Orion mixes the board into a fresh arrangement.'},row:{name:'ROW RIDER',icon:'i-car',help:'Gemma drives through an entire row. Tap any piece in that row.'},comet:{name:'COMET CROSS',icon:'i-comet',help:'Nova clears a full row and column. Tap their crossing point.'}};
  const defaultSave = () => ({version:1,unlocked:1,stars:Array(12).fill(0),best:Array(12).fill(0),sound:true,music:true,motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,active:null,tutorialSeen:false,gemmaSeen:[],bestCombo:0});
  // Inside the Play4Perks app the server deals the board, plays the moves again and gives the points
  // (../points.js, server/miniGames.js). A round is then never kept on the phone: it could be changed there.
  const APP = window.P4PPoints?.inApp ? window.P4PPoints : null;
  let round = null, wonLevels = [], asking = false;
  let storageReadAvailable = true;
  let save = loadSave(), engine = null, busy = false, selected = null, activeBooster = null, screen = 'lobby', epoch = 0, lastFocus = null;
  let hintTimer = null, toastTimer = null, pointerStart = null, dialogKind = null, afterDialog = null, autoPause = false, audioCtx = null;
  let tilesById = new Map(), sessionBest = 0, roundPointAwarded = false, roundCompletionDispatched = false, launching = false;
  let roundSavedActive = save.active, storageWarningShown = false, roundConflictShown = false;
  let pendingActive;
  let pageSuspended = false;
  let lastComboId = null, comboPlayback = false, collectionPreview = false;
  let displayedLevelPoints = pointsTotal(), roundPointFlightShown = false;
  const fmt = n => Math.round(Number(n)||0).toLocaleString('en-US');
  const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, document.hidden||pageSuspended ? 0 : motionEnabled() ? ms : Math.min(ms,30)));

  function loadSave(){
    let raw;
    try{raw=localStorage.getItem(STORE);storageReadAvailable=true;}
    catch{storageReadAvailable=false;return defaultSave();}
    const d = defaultSave();
    try {
      const s = JSON.parse(raw);
      if (s && s.version === 1){
        d.unlocked = Number.isInteger(s.unlocked) ? Math.max(1,Math.min(12,s.unlocked)) : 1;
        for(let i=0;i<12;i++){
          d.stars[i] = Number.isInteger(s.stars?.[i]) ? Math.max(0,Math.min(3,s.stars[i])) : 0;
          d.best[i] = Number.isFinite(s.best?.[i]) ? Math.max(0,Math.min(99999999,Math.round(s.best[i]))) : 0;
        }
        d.sound = s.sound !== false; d.music = s.music !== false; d.motion = typeof s.motion === 'boolean' ? s.motion : d.motion;
        d.tutorialSeen = !!s.tutorialSeen;
        const seen=new Set(Array.isArray(s.gemmaSeen)?s.gemmaSeen.slice(0,100):[]);
        d.gemmaSeen=COMBO_IDS.filter(id=>seen.has(id));
        d.bestCombo=Number.isInteger(s.bestCombo)?Math.max(0,Math.min(99,s.bestCombo)):0;
        if (typeof s.active === 'string' && s.active.length < 50000 && !APP) d.active = s.active;
      }
    } catch {/* Independent completion records may still recover a damaged main save. */}
    for(let level=1;level<=12;level++){
      const record=readCompletion(level).record;
      if(record)mergeCompletion(d,record);
    }
    return d;
  }
  function completionKey(level){return COMPLETION_STORE+String(level).padStart(2,'0');}
  function readCompletion(level){
    let raw;
    try{raw=localStorage.getItem(completionKey(level));}catch{return {readable:false,record:null};}
    try{
      if(typeof raw!=='string'||raw.length>512)return {readable:true,record:null};
      const record=JSON.parse(raw);
      if(!record||Array.isArray(record)||record.version!==1||record.level!==level||
        !Number.isInteger(record.stars)||record.stars<1||record.stars>3||
        !Number.isInteger(record.best)||record.best<0||record.best>99999999)return {readable:true,record:null};
      return {readable:true,record:{version:1,level,stars:record.stars,best:record.best}};
    }catch{return {readable:true,record:null};}
  }
  function mergeCompletion(target,record){
    target.stars[record.level-1]=Math.max(target.stars[record.level-1],record.stars);
    target.best[record.level-1]=Math.max(target.best[record.level-1],record.best);
    target.unlocked=Math.max(target.unlocked,Math.min(12,record.level+1));
  }
  function persistCompletions(){
    // Each level has its own key, so a stale whole-save write in another tab
    // cannot erase an unrelated completed level. This is not an account ledger.
    for(let level=1;level<=12;level++){
      if(save.stars[level-1]<=0)continue;
      const stored=readCompletion(level);
      if(!stored.readable)continue;
      if(stored.record)mergeCompletion(save,stored.record);
      const record={version:1,level,stars:save.stars[level-1],best:save.best[level-1]};
      if(stored.record&&stored.record.stars===record.stars&&stored.record.best===record.best)continue;
      try{localStorage.setItem(completionKey(level),JSON.stringify(record));}
      catch{/* Optional completion backups must not block the main round save. */}
    }
  }
  function mergeStoredProgress(stored=loadSave()){
    for(let i=0;i<12;i++){
      save.stars[i]=Math.max(save.stars[i],stored.stars[i]);
      save.best[i]=Math.max(save.best[i],stored.best[i]);
    }
    save.unlocked=Math.max(save.unlocked,stored.unlocked);
    save.gemmaSeen=COMBO_IDS.filter(id=>save.gemmaSeen.includes(id)||stored.gemmaSeen.includes(id));
    save.bestCombo=Math.max(save.bestCombo,stored.bestCombo);
    return stored;
  }
  function persist({active,expectedActive=roundSavedActive,claimActive=false}={}){
    const previousActive=save.active;
    const stored=mergeStoredProgress();
    const wantsActive=active!==undefined;
    if(!storageReadAvailable){
      if(wantsActive){save.active=active;pendingActive=active;}
      return warnStorageFailure();
    }
    const ownsActive=claimActive||stored.active===expectedActive;
    const writtenActive=wantsActive&&ownsActive?active:stored.active;
    save.active=pendingActive!==undefined&&!(wantsActive&&ownsActive)?pendingActive:writtenActive;
    persistCompletions();
    try{
      // A settings write may preserve another tab's active round on disk while
      // this page retains a newer round that could not previously be saved.
      localStorage.setItem(STORE,JSON.stringify({...save,active:writtenActive}));
      if(wantsActive&&ownsActive){roundSavedActive=writtenActive;pendingActive=undefined;save.active=writtenActive;}
      if(pendingActive===undefined)storageWarningShown=false;
      if(wantsActive&&!ownsActive&&screen==='game'&&!roundConflictShown){
        roundConflictShown=true;
        toast('Another tab has the saved round. Completed levels still save here.',5000);
      }
      return true;
    }catch{
      if(wantsActive&&ownsActive){save.active=active;pendingActive=active;}
      else save.active=pendingActive!==undefined?pendingActive:previousActive;
      return warnStorageFailure();
    }
  }
  function warnStorageFailure(){
    if(!storageWarningShown){
      storageWarningShown=true;
      const message='Progress cannot be saved in this browser. Keep this page open to continue.';
      toast(message,5000);announce(message);
    }
    return false;
  }
  function pointsTotal(){return APP?wonLevels.length:save.stars.filter(stars=>stars>0).length;}
  function pointEarned(level){return APP?wonLevels.includes(level):save.stars[level-1]>0;}
  // The levels won this week. They open the next one here too, on a phone that has not seen them yet.
  function keepWon(levels){
    if(!levels)return;
    wonLevels=levels;
    save.unlocked=Math.max(save.unlocked,Math.min(12,Math.max(0,...levels)+1));
  }
  // What the big button plays: the first open level that still gives its point this week.
  function levelToPlay(){
    for(let level=1;APP&&level<=save.unlocked;level++)if(!wonLevels.includes(level))return level;
    return save.unlocked;
  }
  // The moves of this round, as the server plays them again. A won round is sent at once.
  function writeDown(game){
    const own=round;
    for(const kind of ['swap','booster']){
      const play=game[kind].bind(game);
      game[kind]=(a,b)=>{
        const result=play(a,b);
        if(result.ok&&own.run){
          own.moves.push([a,b??null]);
          if(game.state.status==='won')own.sent=APP.won(own.run,own.moves).then(answer=>{own.answer=answer;keepWon(answer.levels);});
        }
        return result;
      };
    }
  }
  function recordWinState(s){
    if(!s||s.status!=='won'||!Number.isInteger(s.level)||s.level<1||s.level>12)return false;
    mergeStoredProgress();
    const firstClear=save.stars[s.level-1]===0;
    save.stars[s.level-1]=Math.max(save.stars[s.level-1],Math.max(1,s.stars));
    save.best[s.level-1]=Math.max(save.best[s.level-1],s.score);
    save.unlocked=Math.max(save.unlocked,Math.min(12,s.level+1));
    return firstClear&&!APP;
  }
  function saveRound(claimActive=false){
    if(engine?.state.status==='won')roundPointAwarded=recordWinState(engine.state)||roundPointAwarded;
    const active=!APP&&engine&&engine.state.status==='playing'?engine.serialize():null;
    persist({active,claimActive});
  }
  function deviceReducedMotion(){return matchMedia('(prefers-reduced-motion: reduce)').matches;}
  function motionEnabled(){return save.motion&&!deviceReducedMotion();}
  function syncBoardVFX(){
    try{window.PerkVFX?.configure?.({active:screen==='game'&&!busy&&!dialogKind&&!document.hidden&&!pageSuspended&&motionEnabled(),motion:motionEnabled()});}catch{/* Optional decoration cannot interrupt play. */}
  }
  function resetBoardVFX(){try{window.PerkVFX?.reset?.();}catch{/* Effects never own game state. */}}
  function reduced(){document.documentElement.classList.toggle('reduced-motion',!motionEnabled());syncBoardVFX();}
  function updateSound(){document.querySelectorAll('.sound-button').forEach(b=>{b.innerHTML=icon(save.sound?'i-sound':'i-muted');b.setAttribute('aria-label',save.sound?'Turn sound off':'Turn sound on');b.setAttribute('aria-pressed',String(save.sound));});window.PerkAudio?.configure({enabled:save.sound,music:save.music});}
  function sound(kind='tap'){
    if(!save.sound||document.hidden||pageSuspended)return;
    try {
      audioCtx ||= new (window.AudioContext||window.webkitAudioContext)();
      if(audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});
      const t=audioCtx.currentTime, dur=kind==='reward'?.24:kind==='clear'?.12:.065;
      const length=Math.max(1,Math.floor(audioCtx.sampleRate*dur));
      const buffer=audioCtx.createBuffer(1,length,audioCtx.sampleRate), data=buffer.getChannelData(0);
      for(let i=0;i<length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/length,3);
      const src=audioCtx.createBufferSource(), filter=audioCtx.createBiquadFilter(), gain=audioCtx.createGain();
      src.buffer=buffer;filter.type='bandpass';filter.frequency.value=kind==='reward'?1700:kind==='clear'?1100:650;filter.Q.value=kind==='tap'?2:1;
      gain.gain.setValueAtTime(kind==='reward'?.13:kind==='clear'?.1:.07,t);gain.gain.exponentialRampToValueAtTime(.001,t+dur);
      src.connect(filter);filter.connect(gain);gain.connect(audioCtx.destination);src.start(t);src.stop(t+dur);
    }catch{/* Audio is optional. */}
  }
  function toast(message, duration=2400){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').classList.add('visible');toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),duration);}
  function hideToast(){clearTimeout(toastTimer);$('toast').classList.remove('visible');}
  function announce(message){$('announcer').textContent=message;}
  function resumeState(){
    if(!save.active||!window.PerkEngine)return null;
    const attemptedActive=save.active;
    try{
      const restored=new window.PerkEngine({state:save.active,level:save.unlocked});
      if(restored.restored&&restored.state.status==='playing')return restored.snapshot();
      if(restored.restored)recordWinState(restored.state);
    }catch{}
    persist({active:null,expectedActive:attemptedActive});return null;
  }
  function refreshResumeState(){
    const stored=mergeStoredProgress();
    if(storageReadAvailable&&pendingActive===undefined)save.active=stored.active;
    return resumeState();
  }
  function updateLobby(){
    const resumed=refreshResumeState(),hasResume=!!resumed;
    $('playLabel').textContent=hasResume?'KEEP POPPING':'LET’S PLAY';
    let level=levelToPlay();
    if(hasResume)level=resumed.level;
    level=Math.max(1,Math.min(12,Number(level)||1));
    $('playSub').textContent=`${hasResume?'CONTINUE':'LEVEL '+String(level).padStart(2,'0')} · ${NAMES[level-1].toUpperCase()}`;
    $('lobbyStars').textContent=`${save.stars.reduce((a,b)=>a+b,0)} / 36 ★`;
    displayedLevelPoints=pointsTotal();paintLevelPoints();
    $('pointsButton').setAttribute('aria-label',`${pointsTotal()} level points. ${APP?'Every level gives 1 point a week.':'Earn 1 point per newly completed level.'}`);
    updateComboSummary();
  }

  function updateComboSummary(){
    if($('comboSeenCount'))$('comboSeenCount').textContent=String(save.gemmaSeen.length);
    if($('bestComboValue'))$('bestComboValue').textContent=save.bestCombo?String(save.bestCombo)+'×':'—';
    $('gemmaCollectionButton')?.setAttribute('aria-label',`Gemma’s moves: ${save.gemmaSeen.length} of 10 discovered. Best combo ${save.bestCombo}.`);
  }
  function comboForAction(result){
    const frames=Array.isArray(result?.frames)?result.frames:[];
    if(!result?.ok||frames.some(frame=>frame.phase==='boost'))return 0;
    return Math.min(99,frames.reduce((highest,frame)=>frame.phase==='clear'&&Number.isFinite(frame.combo)?Math.max(highest,Math.floor(frame.combo)):highest,0));
  }
  async function celebrateCombo(combo,token,{onImpact}={}){
    const controller=window.GemmaCombo;
    if(combo<CELEBRATION_MIN_COMBO||document.hidden||token!==epoch||typeof controller?.pick!=='function'||typeof controller?.play!=='function')return;
    mergeStoredProgress();
    let entry;
    try{entry=controller.pick({seen:save.gemmaSeen.slice(),lastId:lastComboId});}catch{return;}
    const id=typeof entry==='string'?entry:entry?.id;
    if(!COMBO_IDS.includes(id))return;
    const discovered=!save.gemmaSeen.includes(id);
    if(discovered)save.gemmaSeen.push(id);
    save.bestCombo=Math.max(save.bestCombo,combo);
    // Discoveries are cosmetic, persisted before their animation. They never
    // change level points or dispatch a level-completion event.
    persist();updateComboSummary();lastComboId=id;comboPlayback=true;
    const onCue=kind=>{if(token===epoch&&!document.hidden&&comboPlayback)return window.PerkAudio?.play(kind,{force:true,volume:(kind==='cheer'||kind==='meow') ? .32 : .45});};
    const impact=()=>{if(token===epoch)return onImpact?.();};
    try{await controller.play(id,{combo,motion:motionEnabled(),discovered,onCue,onImpact:impact});}
    catch{controller.reset?.();}
    finally{if(token===epoch)comboPlayback=false;}
  }
  function collectionCatalog(){
    const catalog=window.GemmaCombo?.catalog;
    return Array.isArray(catalog)?COMBO_IDS.map(id=>catalog.find(entry=>entry.id===id)).filter(Boolean):[];
  }
  const htmlText=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  function showCollection(){
    if(busy||comboPlayback||collectionPreview)return;
    const catalog=collectionCatalog();
    if(catalog.length!==COMBO_IDS.length){toast('Gemma’s moves are still loading. Refresh to try again.');return;}
    mergeStoredProgress();updateComboSummary();
    openDialog('collection',`<span class="eyebrow">GEMMA’S SECRET MOVES</span><h2 id="dialogTitle">Collect the spectacle.</h2><p class="gemma-collection-intro">Reach a 4× combo to unleash Gemma. Each rare celebration plays out across the game world.</p><div class="gemma-collection-stats"><span><strong>${save.gemmaSeen.length} / 10</strong> DISCOVERED</span><span><strong>${save.bestCombo?save.bestCombo+'×':'—'}</strong> BEST COMBO</span></div><div class="gemma-collection-grid">${catalog.map((entry,i)=>{const seen=save.gemmaSeen.includes(entry.id);return `<button class="gemma-move-card ${seen?'is-seen':'is-locked'}" data-gemma-move="${entry.id}" ${seen?'':'disabled'} aria-label="${seen?'Replay '+htmlText(entry.title):'Locked move '+(i+1)+'. Reach a 4 times combo to discover it.'}"><span class="gemma-move-thumb gc-sprite gc-sheet-${i<6?'a':'b'} gc-cell-${i%6}" aria-hidden="true"></span><span class="gemma-move-caption"><strong>${seen?htmlText(entry.title):'MYSTERY MOVE '+String(i+1).padStart(2,'0')}</strong><small>${seen?'WATCH AGAIN':'REACH A 4× COMBO'}</small></span></button>`;}).join('')}</div><p class="levels-footnote">New discoveries come before repeats.<br>Replays are just for fun and do not award points.</p><button id="collectionBack" class="secondary-button">${screen==='game'?'BACK TO GAME':'BACK TO GEMMA'}</button>`);
    document.querySelectorAll('[data-gemma-move]').forEach(button=>button.onclick=()=>previewCombo(button.dataset.gemmaMove,button));
    $('collectionBack').onclick=()=>{closeDialog();readyHint();};
  }
  async function previewCombo(id,button){
    const controller=window.GemmaCombo;
    if(collectionPreview||comboPlayback||busy||dialogKind!=='collection'||document.hidden||!save.gemmaSeen.includes(id)||typeof controller?.play!=='function')return;
    const entry=collectionCatalog().find(item=>item.id===id);if(!entry)return;
    const token=epoch;collectionPreview=true;comboPlayback=true;
    window.PerkAudio?.unlock();
    const onCue=kind=>{if(token===epoch&&!document.hidden&&collectionPreview)return window.PerkAudio?.play(kind,{force:true,volume:(kind==='cheer'||kind==='meow') ? .32 : .45});};
    try{await controller.play(id,{combo:Math.max(CELEBRATION_MIN_COMBO,save.bestCombo),motion:motionEnabled(),onCue});}
    catch{controller.reset?.();}
    finally{
      if(token===epoch){collectionPreview=false;comboPlayback=false;}
      if(token===epoch&&dialogKind==='collection'&&button?.isConnected&&!document.hidden)button.focus({preventScroll:true});
    }
  }
  function switchScreen(name){screen=name;$('lobby').hidden=name!=='lobby';$('game').hidden=name!=='game';document.body.dataset.screen=name;window.scrollTo(0,0);syncBoardVFX();}
  function makeTile(t,index){
    const b=document.createElement('button');b.type='button';b.className='tile';b.setAttribute('role','gridcell');b.dataset.id=String(t.id);b.dataset.type=String(t.type);b.dataset.special=t.special||'';
    const type=t.special==='color'?5:t.type;
    b.innerHTML=`<span class="piece-art" data-type="${type}">${icon('piece-'+type)}</span>${t.special?`<span class="special-mark">${t.special==='row'?'↔':t.special==='col'?'↕':t.special==='bomb'?'✦':'✧'}</span>`:''}`;
    return b;
  }
  function renderBoard(board,{animate=false}={}){
    const box=$('board'), rects=new Map();
    const focused=box.contains(document.activeElement)?document.activeElement.closest('.tile[data-index]'):null;
    const focusedIndex=focused?Number(focused.dataset.index):null;
    if(animate && motionEnabled())tilesById.forEach((b,id)=>rects.set(id,b.getBoundingClientRect()));
    const frag=document.createDocumentFragment(), nextMap=new Map();
    board.forEach((t,i)=>{
      if(!t){const blank=document.createElement('div');blank.className='tile blank';blank.dataset.index=i;frag.append(blank);return;}
      let b=tilesById.get(t.id);
      if(!b || b.dataset.special!==(t.special||'') || Number(b.dataset.type)!==t.type)b=makeTile(t,i);
      b.className='tile'+(t.special?' special special-'+t.special:'');
      b.dataset.index=String(i);b.setAttribute('aria-label',`Row ${Math.floor(i/7)+1}, column ${i%7+1}: ${PIECES[t.type]}${t.special?', '+t.special+' power-up':''}`);
      b.setAttribute('aria-selected',String(i===selected));b.tabIndex=i===0?0:-1;
      if(i===selected)b.classList.add('selected');
      frag.appendChild(b);nextMap.set(t.id,b);
    });
    box.replaceChildren(frag);tilesById=nextMap;
    if(focusedIndex!==null){const target=box.querySelector(`[data-index="${focusedIndex}"]`);if(target){box.querySelectorAll('.tile').forEach(t=>t.tabIndex=-1);target.tabIndex=0;target.focus({preventScroll:true});}}
    if(animate && motionEnabled()){
      nextMap.forEach((b,id)=>{
        const old=rects.get(id), now=b.getBoundingClientRect();
        if(old){const dx=old.x-now.x,dy=old.y-now.y;if(Math.abs(dx)+Math.abs(dy)>1)b.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'translate(0,3px) scale(1.04,.96)',offset:.8},{transform:'translate(0,0) scale(1)'}],{duration:260,easing:'cubic-bezier(.2,.78,.25,1)'});}
        else b.animate([{transform:'translateY(-48px) scale(.6)',opacity:0},{transform:'translateY(3px) scale(1.06,.95)',opacity:1,offset:.78},{transform:'translateY(0) scale(1)',opacity:1}],{duration:280,easing:'cubic-bezier(.2,.78,.25,1)'});
      });
    }
  }
  function updateScore(s){
    $('scoreValue').textContent=fmt(s.score);
    $('goalFill').style.width=Math.min(100,s.score/s.target*100)+'%';
    $('goalStatus').textContent=s.score>=s.target?'Goal reached. Beautifully done!':`${fmt(Math.max(0,s.target-s.score))} to your goal`;
  }
  function paintLevelPoints(){
    if($('levelPointsValue'))$('levelPointsValue').textContent=String(displayedLevelPoints);
    $('pointsValue').textContent=String(displayedLevelPoints);
  }
  function updateStats(s,{deferScore=false}={}){
    $('movesValue').textContent=s.moves;$('targetValue').textContent=fmt(s.target);
    if(!deferScore)updateScore(s);
    document.querySelector('.moves-stat').classList.toggle('low',s.moves<=5);
    const max=window.PerkEngine.METER_TARGET||32;$('perkFill').style.width=Math.min(100,s.meter/max*100)+'%';$('meterFraction').textContent=`${s.meter} / ${max}`;
    $('levelLabel').textContent='LEVEL '+String(s.level).padStart(2,'0');$('levelName').textContent=NAMES[s.level-1]||'Gemma’s Garden';
    const stars=Number(s.stars)||0;$('levelStars').textContent='★'.repeat(stars)+'☆'.repeat(Math.max(0,3-stars));$('levelStars').setAttribute('aria-label',`${stars} stars`);
    const alreadyEarned=pointEarned(s.level);
    paintLevelPoints();
    $('levelReward').setAttribute('aria-label',`${displayedLevelPoints} of 12 level points. ${alreadyEarned?'This level’s point has already been earned.':'Complete this level for 1 point.'}`);
    for(const kind of Object.keys(BOOSTERS)){
      $(kind+'Count').textContent=s.boosters[kind];const b=document.querySelector(`[data-booster="${kind}"]`);b.disabled=s.boosters[kind]<=0;b.setAttribute('aria-label',`${BOOSTERS[kind].name}: ${s.boosters[kind]} available. ${BOOSTERS[kind].help}`);
    }
  }
  function clearSelection(){selected=null;document.querySelectorAll('.tile.selected,.tile.hinted').forEach(b=>{b.classList.remove('selected','hinted');b.setAttribute('aria-selected','false');});}
  function cancelBooster(){activeBooster=null;document.querySelectorAll('.booster').forEach(b=>b.classList.remove('active'));$('board').classList.remove('booster-target');$('boardHint').textContent='SWIPE OR TAP TO MATCH';}
  function readyHint(){syncBoardVFX();clearTimeout(hintTimer);if(!pageSuspended&&screen==='game'&&!busy&&!dialogKind&&engine?.state.status==='playing')hintTimer=setTimeout(()=>showHint(false),9000);}
  function showHint(user=true){
    if(busy||dialogKind||!engine||engine.state.status!=='playing')return;
    cancelBooster();clearSelection();const h=engine.hint();if(!h){if(user)toast('Gemma is finding a fresh move.');return;}
    [h.a,h.b].forEach(i=>document.querySelector(`.tile[data-index="${i}"]`)?.classList.add('hinted'));
    if(user){sound();toast('Swap the two glowing pieces.');}
    clearTimeout(hintTimer);hintTimer=setTimeout(()=>{document.querySelectorAll('.tile.hinted').forEach(b=>b.classList.remove('hinted'));readyHint();},3200);
  }
  function reactGemma(message){const g=$('gameGemma');g.classList.remove('gemma-react');void g.offsetWidth;g.classList.add('gemma-react');if(message)$('gemmaMessage').textContent=message;}
  function burst(indices,points){
    if(!motionEnabled())return;
    const wrap=$('boardParticles'),wr=wrap.getBoundingClientRect(),colors=['#ffe09c','#d391ff','#a3edff','#ffb4e1'];
    indices.slice(0,12).forEach((index,n)=>{
      const tile=document.querySelector(`.tile[data-index="${index}"]`);if(!tile)return;const r=tile.getBoundingClientRect(),x=r.x+r.width/2-wr.x,y=r.y+r.height/2-wr.y;
      for(let i=0;i<3;i++){const p=document.createElement('i');p.className='particle';p.style.left=x+'px';p.style.top=y+'px';p.style.background=colors[(n+i)%4];p.style.setProperty('--dx',(Math.random()-.5)*100+'px');p.style.setProperty('--dy',(-20-Math.random()*75)+'px');wrap.appendChild(p);setTimeout(()=>p.remove(),850);}
    });
    if(points){const index=indices[Math.floor(indices.length/2)],tile=document.querySelector(`.tile[data-index="${index}"]`);if(tile){const r=tile.getBoundingClientRect(),p=document.createElement('b');p.className='score-float';p.textContent='+'+fmt(points);p.style.left=(r.x+r.width/2-wr.x)+'px';p.style.top=(r.y-wr.y)+'px';wrap.appendChild(p);setTimeout(()=>p.remove(),900);}}
  }
  function comboBanner(text,points){const b=$('comboBanner');b.innerHTML=text+(points?`<small>+${fmt(points)}</small>`:'');b.classList.remove('show');void b.offsetWidth;b.classList.add('show');}
  function pickTile(index){
    if(pageSuspended||busy||dialogKind||!engine||engine.state.status!=='playing')return;
    clearTimeout(hintTimer);document.querySelectorAll('.tile.hinted').forEach(b=>b.classList.remove('hinted'));
    if(activeBooster){const k=activeBooster;cancelBooster();runAction(()=>engine.booster(k,index));return;}
    if(selected===null){selected=index;paintSelection();sound();return;}
    if(selected===index){clearSelection();readyHint();return;}
    const a=selected;if(Math.abs(Math.floor(a/7)-Math.floor(index/7))+Math.abs(a%7-index%7)===1){clearSelection();runAction(()=>engine.swap(a,index));}
    else{selected=index;paintSelection();sound();}
  }
  function paintSelection(){document.querySelectorAll('.tile').forEach(b=>{const chosen=Number(b.dataset.index)===selected;b.classList.toggle('selected',chosen);b.setAttribute('aria-selected',String(chosen));});}
  async function playClearFrame(f,token,{powerful=f.combo>=CELEBRATION_MIN_COMBO,kind=null,originIndex=null,cinematic=false}={}){
    if(token!==epoch)return;
    // A clear frame still contains the original pieces. Its score is already
    // saved by the engine, but the counter waits for those pieces to arrive.
    renderBoard(f.board);updateStats(f,{deferScore:true});
    const indices=f.cleared||[],sourceTiles=new Map(indices.map(i=>[i,document.querySelector(`.tile[data-index="${i}"]`)]));
    let acceptingExplosion=true;
    const markClear=index=>{if(acceptingExplosion&&token===epoch)sourceTiles.get(index)?.classList.add('clear');};
    const staggerRow=kind==='row'&&motionEnabled()&&!document.hidden&&typeof window.PerkVFX?.pop==='function';
    if(!staggerRow)indices.forEach(markClear);
    (f.created||[]).forEach(i=>document.querySelector(`.tile[data-index="${i}"]`)?.classList.add('special-new'));
    sound('clear');
    try{window.PerkFX?.impact?.(f.combo,{motion:motionEnabled()&&!document.hidden});}catch{/* Optional impact only. */}
    if(f.combo>=CELEBRATION_MIN_COMBO){comboBanner(f.combo>=6?'GEMMA-NIFICENT!':`${f.combo}× COMBO!`,f.points);reactGemma('Now that’s a perfect pop!');}
    else if(f.combo>=2)reactGemma(f.combo===3?'A lovely little chain.':'Ooh, a little extra sparkle!');
    if(f.combo>=CELEBRATION_MIN_COMBO&&!cinematic)window.PerkAudio?.play('cheer');
    else if(indices.length>=5)reactGemma('That move had a little magic.');
    let animated=false;
    if(!document.hidden&&typeof window.PerkVFX?.pop==='function'){
      try{await window.PerkVFX.pop(indices,{points:f.points,targetId:'scoreValue',powerful,kind,originIndex,motion:motionEnabled(),onExplode:kind==='row'?markClear:undefined});animated=true;}
      catch{/* The actual clear still finishes if a visual asset is unavailable. */}
    }
    if(token!==epoch){acceptingExplosion=false;return;}
    indices.forEach(markClear);acceptingExplosion=false;
    if(!animated&&!document.hidden){burst(indices,f.points);await sleep(260);}
    if(token===epoch)updateScore(f);
  }
  async function playShuffleFrame(f,token){
    if(token!==epoch)return;
    renderBoard(f.board,{animate:!document.hidden});updateStats(f);
    reactGemma('A fresh little twist. Let’s pop!');toast('Fresh board — your score stays.');await sleep(360);
  }
  async function playAtImpact(frame,token,play,options={}){
    let started=false,clearPromise;
    const onImpact=()=>{
      if(started||token!==epoch)return clearPromise;
      started=true;
      clearPromise=frame?.phase==='clear'?playClearFrame(frame,token,options):frame?.phase==='shuffle'?playShuffleFrame(frame,token):Promise.resolve();
      // The controller does not await this callback. Keep any rejection handled
      // until the frame loop joins it after the cinematic has finished.
      clearPromise.catch(()=>{});
      return clearPromise;
    };
    try{await play(onImpact);}catch{/* A skipped or missing show must still clear the real frame. */}
    if(token!==epoch)return;
    if(!started)onImpact();
    await clearPromise;
  }
  async function playPowerFrame(f,token,onImpact){
    const controller=window.PerkFX;
    if(document.hidden||typeof controller?.playPower!=='function')return;
    let cueActive=true;
    const onCue=kind=>{if(cueActive&&token===epoch&&!document.hidden)return window.PerkAudio?.play(kind,{force:true,volume:(kind==='cheer'||kind==='meow')?.32:.48});};
    try{await controller.playPower(f.booster,f.index,{motion:motionEnabled(),onImpact,onCue});}
    catch{try{controller.reset?.();}catch{/* Optional controller cleanup. */}}
    finally{cueActive=false;}
  }
  async function runAction(action){
    if(pageSuspended||busy||dialogKind||!engine||engine.state.status!=='playing')return;
    displayedLevelPoints=pointsTotal();busy=true;const token=++epoch;syncBoardVFX();clearTimeout(hintTimer);clearSelection();
    let result;
    try{result=action();}catch(err){console.error('Perk Pop action failed',err);busy=false;syncBoardVFX();toast('Let’s try that move again.');return;}
    const peakCombo=comboForAction(result);
    if(peakCombo>=2)save.bestCombo=Math.max(save.bestCombo,peakCombo);
    saveRound();updateComboSummary();
    const frames=result.frames||[],consumed=new Set();
    let celebrationIndex=-1;
    if(peakCombo>=CELEBRATION_MIN_COMBO)frames.forEach((f,i)=>{if(f.phase==='clear'&&Math.floor(f.combo)===peakCombo)celebrationIndex=i;});
    try {
      for(let frameIndex=0;frameIndex<frames.length;frameIndex++){
        if(token!==epoch)return;
        if(consumed.has(frameIndex))continue;
        const f=frames[frameIndex];
        if(f.phase==='clear'){
          if(frameIndex===celebrationIndex){
            renderBoard(f.board);updateStats(f,{deferScore:true});
            await playAtImpact(f,token,onImpact=>celebrateCombo(peakCombo,token,{onImpact}),{powerful:true,cinematic:true});
          }else await playClearFrame(f,token);
        } else if(f.phase==='reward'){
          renderBoard(f.board);updateStats(f);const kind=typeof f.reward==='string'?f.reward:(f.reward?.type||'blast');
          const data=BOOSTERS[kind]||BOOSTERS.blast;
          $('gameChest').classList.remove('chest-react');void $('gameChest').offsetWidth;$('gameChest').classList.add('chest-react');
          reactGemma('Surprise! A new booster just for you.');comboBanner(data.name+'!',0);sound('reward');window.PerkAudio?.play('meow');toast(`Mystery unlocked: +1 ${data.name.toLowerCase()} booster`,2000);await sleep(650);
        } else if(f.phase==='fall') {renderBoard(f.board,{animate:true});updateStats(f);await sleep(285);}
        else if(f.phase==='swap'){renderBoard(f.board,{animate:true});updateStats(f);sound();await sleep(170);}
        else if(f.phase==='invalid'){renderBoard(f.board,{animate:true});updateStats(f);await sleep(160);}
        else if(f.phase==='shuffle')await playShuffleFrame(f,token);
        else if(f.phase==='boost'){
          renderBoard(f.board);updateStats(f);sound('reward');reactGemma(f.booster==='row'?'Buckle up. Gemma’s coming through!':'Let’s make a little magic!');
          const next=frames[frameIndex+1];
          const impactFrame=next&&['clear','shuffle'].includes(next.phase)?next:null;
          if(impactFrame)consumed.add(frameIndex+1);
          await playAtImpact(impactFrame,token,onImpact=>playPowerFrame(f,token,onImpact),{powerful:true,kind:f.booster,originIndex:f.index,cinematic:true});
        }
        else {renderBoard(f.board);updateStats(f);}
      }
      if(token!==epoch)return;
      renderBoard(engine.state.board);updateStats(engine.state);
      if(!result.ok)toast(result.reason==='no-match'?'That swap needs to make a match.':result.reason==='empty'?'Fill the Perk Meter for more boosters.':'Try swapping two neighboring pieces.');
      busy=false;saveRound();
      if(engine.state.status==='won')finishLevel();
      else if(engine.state.status==='lost')loseLevel();
      else if(autoPause){autoPause=false;openPause();}
      else readyHint();
      syncBoardVFX();
    }catch(err){if(token!==epoch)return;console.error('Perk Pop display failed',err);busy=false;renderBoard(engine.state.board);updateStats(engine.state);saveRound();if(engine.state.status==='won')finishLevel();else if(engine.state.status==='lost')loseLevel();else readyHint();syncBoardVFX();}
  }
  async function startLevel(level,resume=false){
    if(pageSuspended||asking)return;
    if(!window.PerkEngine){toast('The game is still loading. Please refresh in a moment.');return;}
    level=Math.max(1,Math.min(12,Number(level)||1));
    if(APP){
      asking=true;const asked=epoch;
      const slow=setTimeout(()=>toast('Getting your board…',9000),700);
      const answer=await APP.level(level);asking=false;clearTimeout(slow);hideToast();
      if(asked!==epoch||pageSuspended)return;
      round={run:answer.run,seed:answer.seed,message:answer.message,moves:[]};keepWon(answer.levels);
    }
    epoch++;busy=false;autoPause=false;roundPointAwarded=false;roundPointFlightShown=false;roundCompletionDispatched=false;roundConflictShown=false;selected=null;pointerStart=null;comboPlayback=false;collectionPreview=false;window.GemmaCombo?.reset?.();window.PerkFX?.reset?.();resetBoardVFX();cancelBooster();clearTimeout(hintTimer);closeDialog();
    displayedLevelPoints=pointsTotal();
    engine=resume&&save.active?new window.PerkEngine({state:save.active,level}):new window.PerkEngine(round?.run?{level,seed:round.seed}:{level});
    if(round)writeDown(engine);
    if(engine.state.status!=='playing')engine=new window.PerkEngine({level});
    sessionBest=save.best[engine.state.level-1];tilesById=new Map();switchScreen('game');
    renderBoard(engine.state.board);updateStats(engine.state);$('gemmaMessage').textContent='Match pieces. Unlock a surprise.';
    saveRound(true);sound();window.PerkFX?.entrance({motion:motionEnabled()});window.PerkAudio?.play('meow');announce(`Level ${engine.state.level}. ${engine.state.moves} moves. Reach ${engine.state.target} score. ${APP?'':'Complete a new level to earn one point.'}`);
    if(!save.tutorialSeen){save.tutorialSeen=true;persist();showHow(true);}else readyHint();
    // Said before the round, not after it.
    if(APP&&!round.run&&round.message)toast(`Just for fun: ${round.message}`,7000);
  }
  function dispatchGameEvent(type,detail){
    const data={type,...detail};window.dispatchEvent(new CustomEvent(type,{detail}));
    if(window.parent!==window){try{const origin=new URL(document.referrer).origin;if(origin===location.origin)window.parent.postMessage(data,origin);}catch{}}
  }
  function finishLevel(){
    if(APP&&round?.sent&&!round.answer){const token=epoch;toast('Adding your point…',30000);round.sent.then(()=>{if(token!==epoch)return;hideToast();finishLevel();});return;}
    const s=engine.state;roundPointAwarded=recordWinState(s)||roundPointAwarded;
    if(APP)roundPointAwarded=round?.answer?.added>0;
    const note=APP?round?.answer?.message||round?.message||'':'';persist({active:null});
    if(!roundCompletionDispatched){roundCompletionDispatched=true;dispatchGameEvent('p4p:perk-pop:level-complete',{version:1,level:s.level,score:s.score,stars:Math.max(1,s.stars),movesLeft:s.moves,levelPointsAwarded:roundPointAwarded?1:0,levelPointsTotal:pointsTotal(),rewardKey:'perk-pop:level:'+s.level});}
    const animatePoint=roundPointAwarded&&!roundPointFlightShown&&!document.hidden&&typeof window.PerkVFX?.awardPoint==='function';
    if(roundPointAwarded)roundPointFlightShown=true;
    displayedLevelPoints=animatePoint?Math.max(0,pointsTotal()-1):pointsTotal();updateStats(s);
    const title=s.level===12?'You’re pure magic!':'Perfectly popped!';
    openDialog('win',`<div class="win-rays" aria-hidden="true"></div><img class="dialog-gemma" src="assets/gemma.png" alt="Gemma celebrating"><span class="eyebrow">${s.level===12?'ALL 12 LEVELS COMPLETE':'LEVEL '+String(s.level).padStart(2,'0')+' COMPLETE'}</span><h2 id="dialogTitle">${title}</h2><div class="result-stars" aria-label="${s.stars} stars">${[1,2,3].map(i=>`<svg class="${i>s.stars?'dim':''}"><use href="#i-star"/></svg>`).join('')}</div><div class="point-reward ${roundPointAwarded?'new-point':''}"><span id="winRewardCoin" class="reward-coin" aria-hidden="true">✦</span><div><strong>${roundPointAwarded?'+1 POINT':APP&&!pointEarned(s.level)?'LEVEL COMPLETE':'POINT ALREADY EARNED'}</strong><small><b id="winPointsBalance">${displayedLevelPoints}</b> / 12 level points · ${roundPointAwarded?'A little magic, earned.':'Replay for more stars.'}</small></div></div>${note?`<p class="p4p-note">${note}</p>`:''}<div class="result-stats"><div><span>YOUR SCORE</span><strong>${fmt(s.score)}</strong></div><div><span>MOVES LEFT</span><strong>${s.moves}</strong></div></div><button id="nextLevel" class="primary-button">${s.level===12?'BACK TO MY LEVELS':'NEXT LEVEL'}</button><button id="replayWin" class="secondary-button">Play this level again</button><button id="winHome" class="text-button">Back to Gemma</button>`,false);
    $('nextLevel').onclick=()=>{if(s.level===12){goHome();showLevels();}else startLevel(s.level+1);};
    $('replayWin').onclick=()=>startLevel(s.level);$('winHome').onclick=goHome;sound('reward');window.PerkAudio?.play('cheer',{force:true});announce(`Level complete. ${fmt(s.score)} score and ${s.stars} stars. ${roundPointAwarded?'One point earned.':APP?note:'Point already earned.'} ${pointsTotal()} total level points.`);
    const token=epoch,balance=$('winPointsBalance');if(balance)balance.textContent=String(displayedLevelPoints);
    if(animatePoint){
      const arrive=()=>{
        if(token!==epoch)return;
        displayedLevelPoints=pointsTotal();paintLevelPoints();
        if(dialogKind==='win'&&balance?.isConnected&&$('winPointsBalance')===balance)balance.textContent=String(displayedLevelPoints);
        if(engine?.state===s)updateStats(s);
      };
      try{Promise.resolve(window.PerkVFX.awardPoint({sourceId:'winRewardCoin',targetId:'winPointsBalance',motion:motionEnabled(),startDelay:motionEnabled()?280:0})).then(arrive,arrive);}catch{arrive();}
    }
  }
  function loseLevel(){
    APP?.over?.();
    const s=engine.state;persist({active:null});
    openDialog('loss',`<img class="dialog-gemma" src="assets/gemma.png" alt="Cloud Gemma"><span class="eyebrow">A FRESH START AWAITS</span><h2 id="dialogTitle">One more little try?</h2><p>You made ${fmt(s.score)} of ${fmt(s.target)}.<br>Gemma’s ready for another round.</p><button id="retryLevel" class="primary-button">TRY AGAIN</button><button id="lossHome" class="secondary-button">Back to Gemma</button>`,false);
    $('retryLevel').onclick=()=>startLevel(s.level);$('lossHome').onclick=goHome;window.PerkAudio?.play('purr');announce('Out of moves. Try again or return to the home screen.');
  }
  function goHome(){
    if(busy)return toast('Just finishing this combo…');
    APP?.over?.();autoPause=false;saveRound();epoch++;comboPlayback=false;collectionPreview=false;window.GemmaCombo?.reset?.();window.PerkFX?.reset?.();resetBoardVFX();clearTimeout(hintTimer);closeDialog();cancelBooster();clearSelection();switchScreen('lobby');updateLobby();
    dispatchGameEvent('p4p:perk-pop:exit',{version:1});
  }
  function openDialog(kind,html,closable=true){
    clearTimeout(hintTimer);if(!dialogKind)lastFocus=document.activeElement;dialogKind=kind;$('dialogContent').innerHTML=html;$('dialogClose').hidden=!closable;$('modalLayer').hidden=false;$('app').inert=true;
    syncBoardVFX();
    $('dialog').classList.remove('dialog-enter');requestAnimationFrame(()=>{if(dialogKind===kind&&!comboPlayback&&!pageSuspended&&!document.hidden)$('dialog').focus();});
  }
  function closeDialog(){
    const was=dialogKind;dialogKind=null;$('modalLayer').hidden=true;$('app').inert=false;
    if(was){
      const available=target=>target?.isConnected&&target!==document.body&&target!==document.documentElement&&!target.hidden&&!target.disabled&&!target.closest?.('[hidden], [inert]');
      const target=[lastFocus,$(screen==='game'?'pauseButton':'playButton'),$(screen==='game'?'hintButton':'levelsButton')].find(available);
      target?.focus?.({preventScroll:true});
    }
    lastFocus=null;syncBoardVFX();if(was==='how'&&screen==='game')readyHint();
  }
  function showHow(inGame=false){
    afterDialog=inGame?'game':null;
    openDialog('how',`<span class="eyebrow">A LITTLE HELP FROM GEMMA</span><h2 id="dialogTitle">Easy to play.<br>Lovely to master.</h2><div class="help-row"><div class="help-art">${icon('piece-0')}</div><div class="help-copy"><strong>Swap. Match. Pop.</strong><span>Swipe a piece toward its neighbor, or tap two neighboring pieces. Match 3 or more.</span></div></div><div class="help-row"><div class="help-art">✦</div><div class="help-copy"><strong>Make a little extra magic.</strong><span>Match 4 for a line blast. Match 5 for a color gem. T and L matches create a burst.</span></div></div><div class="help-row"><div class="help-art">${icon('piece-2')}</div><div class="help-copy"><strong>Five magical friends. Five powers.</strong><span>Blast, Color Pop, Shuffle, Row Rider, and Comet Cross. Your regular matches fill the Perk Meter for more. Boosters don’t cost moves or refill the meter.</span></div></div><div class="help-row"><div class="help-art">${icon('i-star')}</div><div class="help-copy"><strong>One level. One point.</strong><span>Reach the goal before moves run out. ${APP?'Every level gives 1 point a week. On Monday all levels give their point again.':'Each level’s first win earns 1 level point.'} Replay for better scores and stars.</span></div></div><button id="gotIt" class="primary-button">LET’S POP</button>`);
    $('gotIt').onclick=()=>{closeDialog();if(inGame)readyHint();};
  }
  function showLevels(){
    openDialog('levels',`<span class="eyebrow">YOUR LITTLE ADVENTURE</span><h2 id="dialogTitle">A world of sparkle.</h2><div class="levels-points"><span>✦</span> ${pointsTotal()} / 12 LEVEL POINTS</div><div class="levels-grid">${NAMES.map((name,i)=>`<button class="level-card ${i+1===save.unlocked?'current':''}" data-level="${i+1}" ${i+1>save.unlocked?'disabled':''} aria-label="Level ${i+1}: ${name}. ${save.stars[i]} stars${i+1>save.unlocked?'. Locked':''}"><strong>${i+1>save.unlocked?'⌑':String(i+1).padStart(2,'0')}</strong><small>${i+1>save.unlocked?'LOCKED':'★'.repeat(save.stars[i])+'☆'.repeat(3-save.stars[i])}</small><span class="level-point-status">${pointEarned(i+1)?'✓ POINT EARNED':'+1 POINT'}</span></button>`).join('')}</div><p class="levels-footnote">${APP?'1 point for every level, each week.<br>New points on Monday.':'1 point for every newly completed level.<br>Your level points save with your game progress.'}</p>`);
    document.querySelectorAll('[data-level]').forEach(b=>b.onclick=()=>startLevel(Number(b.dataset.level)));
  }
  function showPoints(){
    openDialog('points',`<span class="eyebrow">A LITTLE MAGIC, EARNED</span><h2 id="dialogTitle">Your level points.</h2><div class="points-big"><span>✦</span><strong>${pointsTotal()}</strong><small>/ 12</small></div><p>${APP?'Every level gives <strong>1 point</strong> a week.':'Complete a new level to earn <strong>1 point</strong>.'}<br>Replay levels for a higher score and more stars.</p><p class="levels-footnote">${APP?'They go into your weekly meter on the Games page.':'These are your in-game level points, saved on this device.'}</p><button id="pointsLevels" class="primary-button">EXPLORE MY LEVELS</button>`);
    $('pointsLevels').onclick=showLevels;
  }
  function openPause(){
    if(busy){toast('Just finishing this combo…');return;}cancelBooster();clearSelection();saveRound();
    openDialog('pause',`<span class="eyebrow">TAKE A LITTLE BREATHER</span><h2 id="dialogTitle">Gemma can wait.</h2><div class="toggle-row"><span>All audio</span><button id="soundToggle" class="toggle-control ${save.sound?'on':''}" role="switch" aria-checked="${save.sound}" aria-label="All audio"></button></div><div class="toggle-row"><span>Magical music</span><button id="musicToggle" class="toggle-control ${save.music?'on':''}" role="switch" aria-checked="${save.music}" aria-label="Magical music"></button></div><div class="toggle-row"><span>${deviceReducedMotion()?'Animations (device reduced motion)':'Animations'}</span><button id="motionToggle" class="toggle-control ${motionEnabled()?'on':''}" role="switch" aria-checked="${motionEnabled()}" aria-label="Animations" ${deviceReducedMotion()?'disabled':''}></button></div><div class="pause-buttons"><button id="resumeButton" class="primary-button">KEEP POPPING</button><button id="pauseCollection" class="secondary-button">GEMMA’S MOVES · ${save.gemmaSeen.length} / 10</button><button id="restartButton" class="text-button">Restart this level</button><button id="pauseHome" class="text-button">${APP?'Exit this level':'Save & exit game'}</button></div>`);
    $('soundToggle').onclick=e=>{save.sound=!save.sound;persist();updateSound();e.currentTarget.classList.toggle('on',save.sound);e.currentTarget.setAttribute('aria-checked',save.sound);sound();};
    $('musicToggle').onclick=e=>{save.music=!save.music;persist();updateSound();e.currentTarget.classList.toggle('on',save.music);e.currentTarget.setAttribute('aria-checked',save.music);};
    $('motionToggle').onclick=e=>{save.motion=!save.motion;persist();reduced();e.currentTarget.classList.toggle('on',save.motion);e.currentTarget.setAttribute('aria-checked',save.motion);};
    $('resumeButton').onclick=()=>{closeDialog();readyHint();};
    $('restartButton').onclick=()=>{const level=engine.state.level;openDialog('restart',`<span class="eyebrow">A CLEAN SLATE</span><h2 id="dialogTitle">Restart this level?</h2><p>Your current round will start over.<br>Your completed levels stay saved.</p><button id="confirmRestart" class="primary-button">RESTART LEVEL</button><button id="cancelRestart" class="secondary-button">Keep playing</button>`);$('confirmRestart').onclick=()=>startLevel(level);$('cancelRestart').onclick=()=>{closeDialog();readyHint();};};
    $('pauseHome').onclick=goHome;$('pauseCollection').onclick=showCollection;
  }
  function setupEvents(){
    $('playButton').onclick=async()=>{if(launching||pageSuspended)return;if(!window.PerkEngine){toast('The game is still loading. Please refresh in a moment.');return;}launching=true;const launchEpoch=epoch;$('lobby').inert=true;$('playButton').disabled=true;$('playButton').classList.add('launching');window.PerkAudio?.unlock();window.PerkAudio?.play('meow',{force:true});try{await sleep(420);if(pageSuspended||launchEpoch!==epoch)return;const resumed=refreshResumeState();startLevel(resumed?.level||levelToPlay(),!!resumed);}finally{launching=false;$('lobby').inert=false;$('playButton').disabled=false;$('playButton').classList.remove('launching');}};
    if($('gemmaCollectionButton'))$('gemmaCollectionButton').onclick=showCollection;
    $('levelsButton').onclick=showLevels;$('pointsButton').onclick=showPoints;$('howButton').onclick=()=>showHow(false);
    $('pauseButton').onclick=openPause;$('exitButton').onclick=goHome;$('hintButton').onclick=()=>showHint(true);
    $('chestButton').onclick=()=>{if(!engine)return;const max=window.PerkEngine.METER_TARGET||32;toast(`${Math.max(0,max-engine.state.meter)} more pieces to a mystery booster.`);};
    const greetGemma=()=>{window.PerkAudio?.unlock();window.PerkAudio?.play('meow',{force:true});reactGemma('You’ve got this. One lovely move at a time.');};
    $('gameGemma').onclick=greetGemma;$('lobbyGemma').onclick=greetGemma;
    [$('gameGemma'),$('lobbyGemma')].forEach(g=>g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();greetGemma();}}));
    document.querySelectorAll('.sound-button').forEach(b=>b.onclick=()=>{save.sound=!save.sound;persist();updateSound();sound();});
    document.querySelectorAll('[data-booster]').forEach(b=>b.onclick=()=>{
      if(busy||dialogKind||!engine||engine.state.status!=='playing')return;
      const kind=b.dataset.booster;clearSelection();clearTimeout(hintTimer);
      if(activeBooster===kind){cancelBooster();readyHint();return;}
      cancelBooster();if(engine.state.boosters[kind]<=0)return;
      if(kind==='shuffle'){runAction(()=>engine.booster(kind));return;}
      activeBooster=kind;b.classList.add('active');$('board').classList.add('booster-target');$('boardHint').textContent='TAP A PIECE · TAP BOOSTER TO CANCEL';toast(BOOSTERS[kind].help);sound();
    });
    const board=$('board');
    board.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||busy||dialogKind||e.button>0)return;
      const t=e.target.closest('.tile[data-index]');if(!t)return;
      pointerStart={id:e.pointerId,index:Number(t.dataset.index),x:e.clientX,y:e.clientY};
      try{board.setPointerCapture(e.pointerId);}catch{}e.preventDefault();
    });
    board.addEventListener('pointerup',e=>{
      if(!pointerStart||e.pointerId!==pointerStart.id)return;
      const p=pointerStart;pointerStart=null;
      try{board.releasePointerCapture(e.pointerId);}catch{}
      if(busy||dialogKind)return;
      const dx=e.clientX-p.x,dy=e.clientY-p.y;
      if(Math.max(Math.abs(dx),Math.abs(dy))>=18 && !activeBooster){
        let n=p.index;if(Math.abs(dx)>Math.abs(dy)){const c=p.index%7+(dx>0?1:-1);if(c<0||c>6)return;n+=dx>0?1:-1;}else{const r=Math.floor(p.index/7)+(dy>0?1:-1);if(r<0||r>6)return;n+=dy>0?7:-7;}
        clearSelection();runAction(()=>engine.swap(p.index,n));
      } else pickTile(p.index);
      e.preventDefault();
    });
    board.addEventListener('pointercancel',()=>{pointerStart=null;});
    // Screen readers activate native buttons with a click and no pointer events.
    // Pointer interactions already resolve on pointerup; keyboard defaults are
    // prevented below, so accepting detail=0 does not double-play those moves.
    board.addEventListener('click',e=>{
      if(e.detail!==0)return;
      const tile=e.target.closest('.tile[data-index]');
      if(tile)pickTile(Number(tile.dataset.index));
    });
    board.addEventListener('keydown',e=>{
      const b=e.target.closest('.tile[data-index]');if(!b)return;const i=Number(b.dataset.index);let n=i;
      if(e.key==='ArrowLeft')n=i%7>0?i-1:i;if(e.key==='ArrowRight')n=i%7<6?i+1:i;if(e.key==='ArrowUp')n=i>=7?i-7:i;if(e.key==='ArrowDown')n=i<42?i+7:i;
      if(e.key.startsWith('Arrow')){e.preventDefault();document.querySelectorAll('.tile').forEach(t=>t.tabIndex=-1);const next=board.querySelector(`[data-index="${n}"]`);if(next){next.tabIndex=0;next.focus();}}
      if(e.key==='Enter'||e.key===' '){e.preventDefault();pickTile(i);}
    });
    $('dialogClose').onclick=()=>{if(dialogKind==='win'||dialogKind==='loss')return;closeDialog();readyHint();};
    $('modalLayer').addEventListener('click',e=>{if(e.target===$('modalLayer')&&!['win','loss'].includes(dialogKind)){closeDialog();readyHint();}});
    document.addEventListener('keydown',e=>{
      if(comboPlayback){if(e.key==='Escape'){e.preventDefault();window.GemmaCombo?.reset?.();}return;}
      if(e.key==='Escape'){
        if(dialogKind&&!['win','loss'].includes(dialogKind)){closeDialog();readyHint();}
        else if(activeBooster){cancelBooster();clearSelection();readyHint();}
        else if(selected!==null){clearSelection();readyHint();}
        else if(screen==='game'&&!dialogKind)openPause();
      }
      if(e.key==='Tab'&&dialogKind){const focusable=[...$('dialog').querySelectorAll('button:not([disabled]):not([hidden]),[href],[tabindex="0"]')];if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===$('dialog'))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===$('dialog'))){e.preventDefault();first.focus();}}
    });
    document.addEventListener('visibilitychange',()=>{if(pageSuspended)return;if(document.hidden){window.GemmaCombo?.reset?.();window.PerkFX?.reset?.();resetBoardVFX();}syncBoardVFX();if(document.hidden&&screen==='game'&&!dialogKind){if(busy)autoPause=true;else openPause();}});
    document.addEventListener('pointerdown',()=>{window.PerkAudio?.unlock();window.P4PIntro?.playSound(save.sound);},{once:true});
    document.addEventListener('keydown',()=>{window.PerkAudio?.unlock();window.P4PIntro?.playSound(save.sound);},{once:true});
    window.addEventListener('pagehide',()=>{
      // The page can exit before visibilitychange. Invalidate queued cosmetic
      // continuations before resetting their controllers; the engine is resolved.
      pageSuspended=true;epoch++;busy=false;autoPause=false;pointerStart=null;comboPlayback=false;collectionPreview=false;clearTimeout(hintTimer);
      window.GemmaCombo?.reset?.('pagehide');window.PerkFX?.reset?.('pagehide');resetBoardVFX();
      if(engine&&screen==='game')saveRound();
    });
    window.addEventListener('pageshow',()=>{
      if(!pageSuspended)return;pageSuspended=false;
      if(screen==='game'&&engine){
        displayedLevelPoints=pointsTotal();renderBoard(engine.state.board);updateStats(engine.state);
        if(engine.state.status==='won')finishLevel();
        else if(engine.state.status==='lost')loseLevel();
        else if(!dialogKind)openPause();
      }else updateLobby();
      syncBoardVFX();
    });
  }
  async function boot(){
    reduced();window.P4PIntro?.init();updateSound();setupEvents();updateLobby();
    const world=matchMedia('(max-width: 700px)').matches?'assets/console-world-mobile.png':'assets/console-world.png';
    const assets=['assets/gemma.png','assets/chest.png','assets/tiles.png','assets/powerup-cast.png','assets/gemma-combos-a.png','assets/gemma-combos-b.png','assets/gemma-motion.png',world];let loaded=0;
    await Promise.all(assets.map(src=>new Promise(resolve=>{const img=new Image();let done=false;const complete=ok=>{if(done)return;done=true;clearTimeout(timer);if(ok&&src.includes('tiles'))document.documentElement.classList.add('has-tiles');loaded++;const progress=Math.round(loaded/assets.length*100);if(window.P4PIntro)window.P4PIntro.setProgress(progress);else{$('loadFill').style.width=progress+'%';$('loadPercent').textContent=progress+'%';}resolve();};const timer=setTimeout(()=>complete(false),10000);img.onload=()=>complete(true);img.onerror=()=>complete(false);img.src=src;})));
    if(window.P4PIntro)await window.P4PIntro.finish();else{$('loading').classList.add('loaded');setTimeout(()=>$('loading').remove(),500);}
  }
  if(APP)APP.levels().then(answer=>{keepWon(answer.levels);if(screen==='lobby')updateLobby();});
  boot();
})();

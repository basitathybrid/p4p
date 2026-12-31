/* Original Sound-generated music and nonverbal Gemma reactions. */
(() => {
  'use strict';
  let enabled = true, musicEnabled = true, unlocked = false, music = null;
  let duckTimer = null, lastCat = 0;
  const playing = new Set();
  const sources = {
    meow:'assets/gemma-meow.mp3', purr:'assets/gemma-purr.mp3',
    cheer:'assets/gemma-cheer.mp3', power:'assets/power-whoosh.mp3',
    combo_burst:'assets/combo-burst.mp3', combo_swoosh:'assets/combo-swoosh.mp3',
    combo_magic:'assets/combo-magic.mp3'
  };
  function makeMusic(){
    if(!music && typeof Audio !== 'undefined'){
      music = new Audio('assets/magic-music.mp3');
      music.loop = true; music.preload = 'metadata'; music.volume = .25;
    }
    return music;
  }
  function sync(){
    const shouldPlay = enabled && musicEnabled && unlocked && !document.hidden;
    if(shouldPlay){const m=makeMusic();if(m?.paused)m.play().catch(()=>{});}
    else music?.pause();
  }
  function unlock(){unlocked=true;sync();}
  function configure(options={}){
    enabled = options.enabled !== false; musicEnabled = options.music !== false;
    window.P4PIntro?.setSoundEnabled?.(enabled);
    if(!enabled){playing.forEach(a=>a.pause());playing.clear();}
    sync();
  }
  function duck(duration=1500){
    if(!music)return;clearTimeout(duckTimer);music.volume=.12;
    duckTimer=setTimeout(()=>{if(music)music.volume=.25;},duration);
  }
  function play(kind, {force=false, volume=.58}={}){
    if(!enabled||!unlocked||document.hidden||!sources[kind]||typeof Audio==='undefined')return;
    if(kind!=='power'&&!kind.startsWith('combo_')){
      const now=Date.now();if(!force&&now-lastCat<2600)return;lastCat=now;
    }
    while(playing.size>=3){const first=playing.values().next().value;first.pause();playing.delete(first);}
    const clip=new Audio(sources[kind]);clip.volume=volume;playing.add(clip);
    const cleanup=()=>playing.delete(clip);clip.addEventListener('ended',cleanup,{once:true});clip.addEventListener('error',cleanup,{once:true});
    clip.play().catch(cleanup);duck(kind.startsWith('combo_')?2200:kind==='purr'?2100:1400);
    // Cinematic callers can stop their own cues on Skip without muting music
    // or interrupting an unrelated game sound. Older callers ignore the handle.
    let stopped=false;
    return ()=>{
      if(stopped)return;stopped=true;
      clip.pause();cleanup();
      if(!playing.size){clearTimeout(duckTimer);if(music)music.volume=.25;}
    };
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){playing.forEach(a=>a.pause());playing.clear();}
    sync();
  });
  window.addEventListener('pagehide',()=>{music?.pause();playing.forEach(a=>a.pause());playing.clear();});
  window.addEventListener('pageshow',sync);
  window.PerkAudio={configure,unlock,play,duck,pause:()=>music?.pause()};
})();

/*
 * Shared P4P Games ident from the user's saved Knockout Kang v12 / Gorilla
 * Smash v10 packages. Visuals and 2.5-second automatic entry are preserved.
 * Perk Pop adapts the controller to the existing #loading asset loader.
 */
(function () {
  'use strict';
  let intro = null, app = null, fill = null, percent = null, progress = null, status = null;
  let initialized = false, completed = false, ready = false, soundPlayed = false;
  let assetProgress = 0, value = 0, age = 0, previous = 0, fadeAt = null;
  let duration = 2500, fadeDuration = 450, frame = 0;
  let promise = null, resolveFinish = null, wasInert = false, oldAriaHidden = null;
  let startupAudio = null, soundEnabled = true;

  function paint() {
    if (!intro || completed) return;
    const presentation = Math.min(1, age / duration);
    const isReady = ready && presentation >= 1;
    value = Math.max(value, isReady ? 100 : Math.min(99, Math.floor(.9 * assetProgress + 10 * presentation)));
    fill.style.width = value + '%';
    percent.textContent = value + '%';
    progress.setAttribute('aria-valuenow', String(value));
    progress.setAttribute('aria-valuetext', value + ' percent' + (isReady ? ', ready to play' : ''));
  }

  function dismiss() {
    if (completed) return;
    completed = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', visibility);
    intro.hidden = true;
    intro.dataset.state = 'complete';
    if (app) {
      app.inert = wasInert;
      if (oldAriaHidden === null) app.removeAttribute('aria-hidden');
      else app.setAttribute('aria-hidden', oldAriaHidden);
    }
    if (document.activeElement === intro) document.getElementById('playButton')?.focus({preventScroll:true});
    if (resolveFinish) resolveFinish();
    document.dispatchEvent(new CustomEvent('p4p:intro:complete'));
  }

  function tick(now) {
    if (completed || !intro) return;
    // Count visible elapsed time, not an assumed minimum frame rate. Hidden
    // intervals reset `previous` below and must not extend or skip the ident.
    const dt = previous ? Math.max(0, now - previous) : 0;
    previous = now;
    if (!document.hidden) {
      age += dt;
      paint();
      if (ready && age >= duration && fadeAt === null) {
        status.textContent = 'READY TO PLAY.';
        intro.dataset.state = 'leaving';
        intro.classList.add('is-leaving');
        fadeAt = age;
      }
      if (fadeAt !== null && age - fadeAt >= fadeDuration) { dismiss(); return; }
    }
    frame = requestAnimationFrame(tick);
  }

  function visibility() {
    previous = 0;
    intro?.classList.toggle('is-suspended', document.hidden);
  }

  function init() {
    if (initialized) return api;
    initialized = true;
    intro = document.getElementById('loading');
    if (!intro) { completed = true; return api; }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    duration = reduced ? 100 : 2500;
    fadeDuration = reduced ? 10 : 450;
    intro.className = 'boot-intro';
    intro.dataset.state = 'loading';
    intro.hidden = false;
    intro.setAttribute('role', 'dialog');
    intro.setAttribute('aria-modal', 'true');
    intro.setAttribute('aria-labelledby', 'p4pBootLogo');
    intro.tabIndex = -1;
    intro.innerHTML = '<div class="boot-orbit" aria-hidden="true"></div>' +
      '<div class="boot-center"><div class="boot-origin">AN ORIGINAL ARCADE EXPERIENCE</div>' +
      '<div id="p4pBootLogo" class="boot-logo" aria-label="P4P Games"><span class="boot-emblem" aria-hidden="true"><i></i><i></i><i></i></span><strong>P4P</strong><span class="boot-wordmark">GAMES</span></div>' +
      '<div class="boot-progress-panel"><div class="boot-progress-label"><span>STARTUP</span><span id="loadPercent">0%</span></div>' +
      '<div id="p4pBootProgress" class="boot-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Game startup progress"><span id="loadFill" class="boot-progress-fill" aria-hidden="true"></span></div></div>' +
      '<p id="p4pBootStatus" class="boot-status" role="status" aria-live="polite">SETTING THE STAGE</p></div>' +
      '<div class="boot-footer"><span>PLAY4PERKS</span><span>READY FOR YOUR NEXT ROUND.</span></div>';
    fill = document.getElementById('loadFill');
    percent = document.getElementById('loadPercent');
    progress = document.getElementById('p4pBootProgress');
    status = document.getElementById('p4pBootStatus');
    app = document.getElementById('app');
    if (app) {
      wasInert = app.inert;
      oldAriaHidden = app.getAttribute('aria-hidden');
      app.inert = true;
      app.setAttribute('aria-hidden', 'true');
    }
    intro.focus({preventScroll:true});
    document.addEventListener('visibilitychange', visibility);
    frame = requestAnimationFrame(tick);
    paint();
    return api;
  }

  function setProgress(next) {
    init();
    if (!Number.isFinite(next) || completed) return;
    assetProgress = Math.max(assetProgress, Math.max(0, Math.min(100, next)));
    paint();
  }

  function finish() {
    init();
    if (completed) return Promise.resolve();
    if (!promise) promise = new Promise(resolve => { resolveFinish = resolve; });
    ready = true;
    assetProgress = 100;
    paint();
    return promise;
  }

  // Call from a real user gesture only. No autoplay prompt or entry tap is added.
  function playSound(enabled = true) {
    if (!enabled || !soundEnabled || soundPlayed || completed || document.hidden || !intro) return;
    soundPlayed = true;
    try {
      startupAudio = new Audio('assets/p4p-intro.mp3');
      startupAudio.volume = .5;
      startupAudio.play().catch(() => { soundPlayed = false; });
    } catch (_) { soundPlayed = false; }
  }

  function setSoundEnabled(enabled) {
    soundEnabled = enabled !== false;
    if (!soundEnabled) startupAudio?.pause();
  }
  window.addEventListener('pagehide', () => startupAudio?.pause());
  document.addEventListener('visibilitychange', () => { if (document.hidden) startupAudio?.pause(); });

  const api = Object.freeze({ init, setProgress, finish, playSound, setSoundEnabled });
  window.P4PIntro = api;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();

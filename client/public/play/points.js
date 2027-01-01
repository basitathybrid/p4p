// Between a free game and the Play4Perks page around it (client/src/components/pages/GamePlay.jsx).
// The game says when a run starts, how many points it has and when it ends; the page asks the server,
// which decides what counts, and sends back what to write: data-p4p="menu" before a run, "result" after it.
// Opened outside the app there is no page to answer, and the texts of the game itself stay.
(() => {
  const inApp = (() => { try { return window.parent !== window && Boolean(window.parent.document); } catch { return false; } })();
  const send = (type, points = 0) => {
    if (inApp) window.parent.dispatchEvent(new window.parent.CustomEvent('p4p:game', { detail: { type, points } }));
  };
  window.addEventListener('p4p:note', (event) => {
    for (const [name, text] of Object.entries(event.detail)) {
      for (const place of document.querySelectorAll(`[data-p4p="${name}"]`)) place.textContent = text;
    }
  });
  // A game of levels: the server deals the board and plays the moves again. No answer within 8 seconds: practice.
  // A won level is sent again when the connection fails (levelGame.js), so it may take longer.
  const ask = (type, detail, seconds = 8) => new Promise((reply) => {
    if (!inApp) return reply({});
    setTimeout(() => reply({ message: 'No answer from Play4Perks, so no point yet. Please check your internet.' }), seconds * 1000);
    window.parent.dispatchEvent(new window.parent.CustomEvent('p4p:game', { detail: { type, ...detail, reply } }));
  });
  if (inApp) document.documentElement.classList.add('in-app');
  window.P4PPoints = Object.freeze({ inApp, levels: () => ask('levels'), level: (level) => ask('level', { level }), won: (run, moves) => ask('won', { run, moves }, 30), start: () => send('start'), over: () => send('over'), points: (points) => send('points', points), end: (points) => send('end', points) });
  document.addEventListener('DOMContentLoaded', () => send('ready'));
})();

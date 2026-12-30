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
  window.P4PPoints = Object.freeze({ start: () => send('start'), points: (points) => send('points', points), end: (points) => send('end', points) });
  document.addEventListener('DOMContentLoaded', () => send('ready'));
})();

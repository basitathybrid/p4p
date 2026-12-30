/** Keep browser gestures and text actions out of the game surface. */
export function guardGameInput(root) {
  const editable = target => target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
  const inGame = event => root.contains(event.target) || event.target === document.body || event.target === document.documentElement || event.target === document;
  const prevent = event => {
    if (inGame(event) && !editable(event.target) && event.cancelable) event.preventDefault();
  };
  for (const name of ['contextmenu', 'selectstart', 'dragstart', 'copy', 'cut', 'paste', 'dblclick']) root.addEventListener(name, prevent);
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(name, prevent, { passive: false });
  // Do not stop propagation: independent fingers still reach punch/guard controls.
  for (const name of ['touchstart', 'touchmove']) root.addEventListener(name, event => {
    if (event.touches.length > 1) prevent(event);
  }, { passive: false });
  root.addEventListener('wheel', event => { if (event.ctrlKey || event.metaKey) prevent(event); }, { passive: false });
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || editable(event.target) || !inGame(event)) return;
    if (['a', 'c', 'x', 'v', '+', '=', '-', '0'].includes(event.key.toLowerCase())) prevent(event);
  }, { capture: true });
}

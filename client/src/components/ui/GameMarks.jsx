// The gold marks of the Games page, drawn as vectors so they are sharp on every screen.
// Their colors are the gradients in GameMarkColors, one copy for the page.
const MARKS = {
  coin: ['0 0 48 48', <><circle cx="24" cy="24" r="22" fill="#8a3f00" /><circle cx="24" cy="23" r="21" fill="url(#gm-gold)" /><circle cx="24" cy="23" r="16.5" fill="url(#gm-amber)" stroke="#a85200" strokeWidth="1.4" /><path fillRule="evenodd" d="M18 13h8.6c5 0 8 2.8 8 7.200s-3 7.300-8 7.300H23.500V33H18Zm5.500 4.600v5.400h2.600c1.900 0 3-.9 3-2.700s-1.100-2.700-3-2.700Z" fill="#fff8d6" stroke="#9a4600" strokeWidth=".9" /></>],
  crown: ['0 0 48 38', <><path d="M7 28 2.500 9.500 14 18 24 3l10 15L45.500 9.500 41 28Z" fill="url(#gm-gold)" stroke="#8a4a00" strokeWidth="1" strokeLinejoin="round" /><rect x="7" y="30.500" width="34" height="5.500" rx="2" fill="url(#gm-gold)" stroke="#8a4a00" strokeWidth="1" /><circle cx="2.800" cy="8.500" r="2.300" fill="#ffd84f" /><circle cx="24" cy="3" r="2.500" fill="#ffd84f" /><circle cx="45.200" cy="8.500" r="2.300" fill="#ffd84f" /></>],
  medal: ['0 0 48 60', <><path d="M14 34 6 56l9-3 5 6 6-20Z" fill="#e0263a" /><path d="M34 34l8 22-9-3-5 6-6-20Z" fill="#b8142c" /><circle cx="24" cy="23" r="21" fill="#8a3f00" /><circle cx="24" cy="22" r="20.500" fill="url(#gm-gold)" /><circle cx="24" cy="22" r="15.500" fill="url(#gm-copper)" /><path d="m24 10.500 3.500 7.700 8.300.9-6.200 5.600 1.800 8.200L24 28.700l-7.400 4.200 1.800-8.200-6.200-5.600 8.300-.9Z" fill="#fff3a0" stroke="#a85200" strokeWidth=".8" /></>],
  lock: ['0 0 24 28', <><path d="M6.500 13V8.500a5.500 5.500 0 0 1 11 0V13" fill="none" stroke="url(#gm-gold)" strokeWidth="3" /><rect x="2" y="12" width="20" height="15" rx="3.500" fill="url(#gm-gold)" stroke="#8a4a00" strokeWidth=".8" /><path d="M12 16.500a2.200 2.200 0 0 1 1.200 4V23.500h-2.400v-3a2.200 2.200 0 0 1 1.200-4Z" fill="#3a1500" /></>],
  play: ['0 0 24 24', <path d="M7 4.500v15L19.500 12Z" fill="currentColor" stroke="currentColor" strokeWidth="1.500" strokeLinejoin="round" />],
  scan: ['0 0 32 28', <path d="M3 9V6a3 3 0 0 1 3-3h4M22 3h4a3 3 0 0 1 3 3v3M29 19v3a3 3 0 0 1-3 3h-4M10 25H6a3 3 0 0 1-3-3v-3M9 14h14" fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" />],
}

export function GameMark({ name }) {
  const [box, drawing] = MARKS[name]
  return <svg className={`game-mark is-${name}`} viewBox={box} aria-hidden="true" focusable="false">{drawing}</svg>
}

export const GameMarkColors = () => (
  <svg className="game-mark-colors" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="gm-gold" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff2a0" /><stop offset=".45" stopColor="#ffc72e" /><stop offset="1" stopColor="#e07f00" /></linearGradient>
      <linearGradient id="gm-amber" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff9d1e" /><stop offset="1" stopColor="#e85d00" /></linearGradient>
      <linearGradient id="gm-copper" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff8a3a" /><stop offset="1" stopColor="#c23a12" /></linearGradient>
    </defs>
  </svg>
)

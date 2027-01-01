import { pointsText, topPrize } from '../../dailySpin'
import './SpinStrip.css'

const TURN = 45
const at = (degrees, radius) => [radius * Math.sin((degrees * Math.PI) / 180), -radius * Math.cos((degrees * Math.PI) / 180)].map((value) => value.toFixed(2)).join(' ')
const SLICE = `M0 0L${at(-TURN / 2, 70)}A70 70 0 0 1 ${at(TURN / 2, 70)}Z`
const SLICES = ['gold', 'deep', 'violet', 'deep', 'gold', 'deep', 'violet', 'deep']
const BULBS = Array.from({ length: 16 }, (_, index) => index * 22.5)
const STAR = `M${Array.from({ length: 10 }, (_, index) => at(index * 36, index % 2 ? 5.6 : 12.5)).join('L')}Z`

// Drawn in lines, so it is sharp at every size. Only the slices turn.
function LittleWheel() {
  return (
    <svg className="ss-wheel" viewBox="-96 -104 192 212" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="ss-rim" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff3b4" /><stop offset=".3" stopColor="#f6b62d" /><stop offset=".55" stopColor="#a35d08" /><stop offset=".8" stopColor="#ffdb60" /><stop offset="1" stopColor="#c0740d" /></linearGradient>
        <linearGradient id="ss-foot" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#8a4c05" /><stop offset=".3" stopColor="#ffdd6b" /><stop offset=".55" stopColor="#f0a52a" /><stop offset="1" stopColor="#7c4204" /></linearGradient>
        <radialGradient id="ss-gold" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="72"><stop offset=".25" stopColor="#d98309" /><stop offset="1" stopColor="#ffe27a" /></radialGradient>
        <radialGradient id="ss-violet" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="72"><stop offset=".25" stopColor="#5310a8" /><stop offset="1" stopColor="#b14dff" /></radialGradient>
        <radialGradient id="ss-deep" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="72"><stop offset=".25" stopColor="#1f0747" /><stop offset="1" stopColor="#5a1fb4" /></radialGradient>
        <linearGradient id="ss-glass" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".34" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <path d="M-22 74 -40 97H40L22 74Z" fill="url(#ss-foot)" />
      <rect x="-54" y="94" width="108" height="12" rx="5" fill="url(#ss-foot)" stroke="#5a2f03" strokeWidth="1" />
      <circle r="85" fill="url(#ss-rim)" stroke="#5a2f03" strokeWidth="1" />
      <circle r="77" fill="#2a0c55" />
      <g className="ss-rotor">
        {SLICES.map((color, index) => <path key={index} d={SLICE} transform={`rotate(${index * TURN})`} fill={`url(#ss-${color})`} stroke="#ffcf56" strokeWidth="1.6" />)}
      </g>
      <circle r="73" fill="none" stroke="url(#ss-rim)" strokeWidth="5" />
      <path d="M-66-14A68 68 0 0 1 66-14Q0-34-66-14Z" fill="url(#ss-glass)" />
      {BULBS.map((degrees) => <circle key={degrees} r="2.7" cy="-81" transform={`rotate(${degrees})`} fill="#fffbe2" />)}
      <circle r="23" fill="url(#ss-rim)" stroke="#5a2f03" strokeWidth="1" /><circle r="17.5" fill="#5310a8" /><path d={STAR} fill="url(#ss-rim)" />
      <path d="M0-58-15-88a17 17 0 1 1 30 0z" fill="url(#ss-rim)" stroke="#4a1a04" strokeWidth="1.6" strokeLinejoin="round" /><circle cy="-91" r="6" fill="#c02bff" stroke="#fff2b0" strokeWidth="1.4" />
    </svg>
  )
}

const Clock = () => <svg className="ss-clock" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9.6" /><path d="M12 6.4V12l3.6 2.2" /></svg>

// The Daily Spin in the mini games banner (Damian, 2027-01-01): what was won today and when the next
// spin is, or the button while today's spin is still there. A tap anywhere opens the wheel.
export function SpinStrip({ spin, onOpen }) {
  const ready = !spin.mine && !spin.soldOut
  return (
    <button type="button" className={`ss${ready ? ' is-ready' : ''}`} aria-haspopup="dialog" onClick={onOpen}>
      <LittleWheel />
      <span className="ss-copy">
        <strong>Daily Spin</strong>{' '}
        <span>{spin.mine
          ? <><b>{pointsText(spin.mine.points).split(' ')[0]}</b> {pointsText(spin.mine.points).split(' ')[1]} won today</>
          : spin.soldOut ? <>Today&apos;s points are all gone</> : <>Win up to <b>{topPrize(spin.prizes).toLocaleString('en-US')}</b> points</>}</span>
      </span>{' '}
      {ready ? <span className="ss-go">Spin now</span> : <span className="ss-next"><Clock /><span>Next spin <b>Tomorrow</b></span></span>}
    </button>
  )
}

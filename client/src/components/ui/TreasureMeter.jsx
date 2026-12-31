import chest from '../../assets/home/treasure-chest.png'
import './TreasureMeter.css'

// The ring runs from the lower left over the top to the lower right: 250 degrees around (100, 100).
const point = (percent, radius = 88) => {
  const angle = ((145 + percent * 2.5) * Math.PI) / 180
  return [100 + radius * Math.cos(angle), 100 + radius * Math.sin(angle)].map((value) => value.toFixed(2))
}
const RING = `M${point(0)} A88 88 0 1 1 ${point(100)}`
const SPARK = 'M0-15Q1.6-1.6 15 0 1.6 1.6 0 15-1.6 1.6-15 0-1.6-1.6 0-15Z'
// Gold dust out of the chest: where each grain starts (%), its size, how far it drifts, its time and its delay.
const DUST = [[26, 3.4, -8, 4.7, 0.0], [56, 3.4, -15, 4.9, 0.4], [37, 2, 5, 6.0, 0.7], [67, 1.6, -4, 5.9, 1.1], [49, 2.9, 1, 5.2, 1.5], [30, 1.6, 7, 4.8, 1.9], [60, 2, 13, 5.6, 2.2], [42, 2, 8, 4.0, 2.6], [71, 3.4, 4, 4.1, 3.0], [53, 1.6, 15, 3.8, 3.3], [35, 2, 15, 4.2, 3.7], [64, 2, -7, 6.1, 4.1], [46, 3.4, 12, 5.3, 4.4], [28, 2, 14, 5.5, 4.8], [57, 2.9, -6, 4.7, 5.2], [39, 2, 14, 4.4, 5.5]]

// Damian's treasure meter (2026-12-31): this week's points of the player's own tier, around a glowing chest.
export function TreasureMeter({ tier, won, limit, percent, count, note, waiting }) {
  return (
    <div className={`tm${`${won}${limit}`.length > 7 ? ' is-long' : ''}${percent === 100 ? ' is-full' : ''}${waiting ? ' is-waiting' : ''}`} role="img" aria-label={`${tier} tier: ${won} of ${limit} points won this week. ${count} ${note}`}>
      <svg className="tm-ring" viewBox="0 0 200 172" aria-hidden="true">
        <defs>
          <linearGradient id="tm-gold" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#f0a52a" /><stop offset=".55" stopColor="#ffd84f" /><stop offset="1" stopColor="#fff0ae" /></linearGradient>
          <linearGradient id="tm-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".62" stopColor="#fff" /><stop offset=".9" stopColor="#fff" stopOpacity="0" /></linearGradient>
          <filter id="tm-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5" /></filter>
          <mask id="tm-mask" maskUnits="userSpaceOnUse" x="-20" y="-20" width="240" height="200"><rect x="-20" y="-20" width="240" height="200" fill="url(#tm-fade)" /></mask>
        </defs>
        <g mask="url(#tm-mask)" fill="none" strokeWidth="10" strokeLinecap="round">
          <path d={RING} stroke="#a02bff" strokeOpacity=".6" strokeWidth="15" filter="url(#tm-soft)" />
          <path d={RING} stroke="#8a22f0" />
          {percent > 0 && <><path d={RING} pathLength="100" strokeDasharray={`${percent} 200`} stroke="#ffb42e" strokeOpacity=".75" strokeWidth="16" filter="url(#tm-soft)" /><path d={RING} pathLength="100" strokeDasharray={`${percent} 200`} stroke="url(#tm-gold)" /></>}
          {percent > 0 && percent < 100 && <g transform={`translate(${point(percent).join(' ')})`}><circle r="11" fill="#ffe9a0" fillOpacity=".8" stroke="none" filter="url(#tm-soft)" /><path className="tm-twinkle" d={SPARK} fill="#fff" stroke="none" transform="scale(1.35)" /></g>}
        </g>
        <path className="tm-twinkle is-1" d={SPARK} fill="#ffd27a" transform="translate(-9 44)" />
        <path className="tm-twinkle is-2" d={SPARK} fill="#f3c9ff" transform="translate(207 118) scale(.85)" />
      </svg>
      <span className="tm-halo" aria-hidden="true" />
      <img src={chest} width="400" height="360" alt="" decoding="sync" />
      <span className="tm-light" aria-hidden="true" />
      <span className="tm-dust" aria-hidden="true">{DUST.map(([left, size, drift, time, delay]) => <i key={delay} style={{ left: `${left}%`, '--size': size, '--drift': drift, animationDuration: `${time}s`, animationDelay: `-${delay}s` }} />)}</span>
      <p className="tm-won"><b>{won}</b><span>/{limit}</span></p>
      <p className="tm-note">{count && <b>{count}</b>} {note}</p>
    </div>
  )
}

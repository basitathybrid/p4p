import { useLayoutEffect, useRef } from 'react'

// The monthly P4P Leaderboard as Damian drew it (2027-01-01), all in lines and shapes, so it is sharp at
// every size. One unit is a 535th of its width; every place below is measured in his picture.
const nf = (value) => Number(value || 0).toLocaleString('en-US')

const star = (cx, cy, far, near) => Array.from({ length: 10 }, (_, i) => {
  const angle = (i * 36 - 90) * (Math.PI / 180)
  const size = i % 2 ? near : far
  return [(cx + Math.cos(angle) * size).toFixed(2), (cy + Math.sin(angle) * size).toFixed(2)]
})
// A cut stone: every half point has its own light.
const SHADES = ['#d26bff', '#7a1fe0', '#8d2cf0', '#4e0fa8', '#a13cff', '#5a12bd', '#c45cff', '#6a18cf', '#f0a6ff', '#9433f5']
function Star({ cx, cy, size }) {
  const points = star(cx, cy, size, size * .47)
  return (
    <g>
      <polygon points={points.join(' ')} fill="#a13cff" stroke="#e9b4ff" strokeWidth={size / 15} strokeLinejoin="round" />
      {points.map((point, i) => <polygon key={i} points={`${cx},${cy} ${point} ${points[(i + 1) % 10]}`} fill={SHADES[i]} />)}
      <polygon points={points.join(' ')} fill="none" stroke="#f2c8ff" strokeOpacity=".7" strokeWidth={size / 22} strokeLinejoin="round" />
    </g>
  )
}

function Crown({ gems }) {
  return (
    <g stroke="#7d4306" strokeWidth=".9" strokeLinejoin="round">
      <path d="M9 41 2 14l15 9L30 4l13 19 15-9-7 27C38 46 22 46 9 41Z" fill="url(#mb-gold)" />
      <path d="M9 41 2 14l15 9-4 19ZM30 4l13 19-7 22-6-1Z" fill="#fff3b0" fillOpacity=".32" stroke="none" />
      <path d="M8 36c14 5 30 5 44 0l-2 8C38 49 22 49 10 44Z" fill="url(#mb-gold-deep)" />
      <g fill="url(#mb-gold)"><circle cx="2.5" cy="12" r="3.6" /><circle cx="30" cy="3.5" r="4" /><circle cx="57.500" cy="12" r="3.6" /></g>
      {gems && <g fill="url(#mb-gem)" stroke="#f3c6ff" strokeWidth=".7"><path d="m30 15 5 9-5 10-5-10Z" /><path d="m14 27 3 5-2 6-4-6ZM46 27l-3 5 2 6 4-6Z" /></g>}
    </g>
  )
}

function Medal({ x, y, size, place }) {
  const hex = (r, dy = 0) => [[0, -1], [.88, -.55], [.88, .42], [0, 1.1], [-.88, .42], [-.88, -.55]].map(([a, b]) => `${(x + a * r).toFixed(1)},${(y + b * r + dy).toFixed(1)}`).join(' ')
  return (
    <g>
      <polygon points={hex(size, size * .1)} fill="#1a0705" fillOpacity=".7" />
      <polygon points={hex(size)} fill={`url(#mb-metal-${place})`} stroke={['#fff0a8', '#ffffff', '#ffd0a4'][place - 1]} strokeWidth="1" strokeLinejoin="round" />
      <polygon points={hex(size * .8)} fill={`url(#mb-face-${place})`} stroke="#3a1a06" strokeOpacity=".35" strokeWidth=".8" strokeLinejoin="round" />
      <text x={x - size * .04} y={y + size * .47} textAnchor="middle" className="mb-number" fontSize={size * 1.25}>{place}</text>
    </g>
  )
}

// Text that gets smaller instead of running out of its place, and only then is cut.
function Fit({ width, size, children, ...rest }) {
  const text = useRef(null)
  useLayoutEffect(() => {
    const element = text.current
    const full = String(children)
    element.textContent = full
    element.setAttribute('font-size', size)
    let long = element.getComputedTextLength()
    if (long <= width) return
    const smaller = Math.max(size * .68, (size * width) / long)
    element.setAttribute('font-size', smaller)
    for (let end = full.length - 1; end > 3 && (long = element.getComputedTextLength()) > width + .5; end -= 1) element.textContent = `${full.slice(0, end).trimEnd()}…`
  }, [children, size, width])
  return <text ref={text} {...rest} />
}

// A streak of light that gets thin at both ends.
const Streak = ({ x1, y1, x2, y2, thick = 1.6, at = .7 }) => {
  const [mx, my] = [x1 + (x2 - x1) * at, y1 + (y2 - y1) * at]
  return <g><path d={`M${x1} ${y1}Q${mx} ${my - thick} ${x2} ${y2}Q${mx} ${my + thick} ${x1} ${y1}Z`} fill="url(#mb-streak)" /><Glint x={mx} y={my} rx={(x2 - x1) * .16} ry={thick * 2.4} /></g>
}
const Glint = ({ x, y, rx, ry, pink }) => <ellipse className="mb-glint" cx={x} cy={y} rx={rx} ry={ry} fill={`url(#mb-glint${pink ? '-pink' : ''})`} />

const Leaf = ({ x, y, turn, size = 1 }) => <path d="M0 0C5-3 7-9 5-15-1-12-4-6 0 0Z" transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`} fill="url(#mb-gold)" stroke="#7d4306" strokeWidth=".5" />
const LAUREL = [[2, 30, 14, .95], [0, 22, -14, 1], [0, 15, -34, 1], [7, 33, 62, .9], [4, 26, 46, 1], [3, 18, 24, .85]]
const Laurel = () => <g><path d="M12 36C3 30-2 20 0 8" fill="none" stroke="url(#mb-gold)" strokeWidth="1.5" />{LAUREL.map(([x, y, turn, size], i) => <Leaf key={i} x={x} y={y} turn={turn} size={size} />)}</g>

const Trophy = () => (
  <g className="mb-trophy">
    <g transform="translate(37 42)"><Laurel /></g>
    <g transform="translate(148 50) scale(-1 1) scale(.92)"><Laurel /></g>
    <path d="M58 92 68 73h46l6 15c-20-3-44-2-62 4Z" fill="url(#mb-foot)" stroke="#c77bff" strokeWidth=".8" />
    <path d="M70 79c13-5 31-5 42 0l2 7c-15-4-32-4-46 0Z" fill="url(#mb-gold)" stroke="#7d4306" strokeWidth=".7" />
    <path d="M72 66h39l-4 8H77Z" fill="url(#mb-foot)" />
    <path d="M60 41c4 24 62 30 65 7 1-8-8-13-17-15" fill="none" stroke="url(#mb-gold)" strokeWidth="3.2" strokeLinecap="round" />
    <g transform="translate(43 16.600) rotate(-18.400) scale(.98)"><Crown /></g>
    <Star cx={92} cy={50} size={26} />
    <path d="M60 41c3 20 40 32 60 15" fill="none" stroke="url(#mb-gold)" strokeWidth="3.4" strokeLinecap="round" />
    <Glint x={92} y={36} rx={9} ry={9} pink />
  </g>
)

const PLATE = 'M37 149 52 145 231 133Q240 132 245 138L259 162 249 197Q247 203 240 203L44 212Q38 212 36 207L24 190Z'
const ROW = 'M38 0H246Q256 0 256 10V30L245 40H40L30 31V9Q30 0 38 0Z'
const GOLD_LIST = { plate: 'url(#mb-bronze)', edge: 'url(#mb-edge-gold)', side: '#5a2a08', glow: '#ff9a2e', shine: 'url(#mb-shine-gold)' }
const PINK_LIST = { plate: 'url(#mb-violet)', edge: 'url(#mb-edge-pink)', side: '#3a0c86', glow: '#a13cff', shine: 'url(#mb-shine-pink)' }

const gift = (row) => (row.gift > 0 ? `+${nf(row.gift)} pts gift` : '')

function First({ row, x, colors, gems, label }) {
  const pts = row.points !== undefined
  const lines = [pts && { text: `${nf(row.points)} pts`, size: 17, color: '#dd9dff' }, gift(row) && { text: gift(row), size: pts ? 11.5 : 13, color: '#ffd75e' }].filter(Boolean)
  const top = lines.length === 2 ? 166 : lines.length ? 176 : 185
  return (
    <g className="mb-first" transform={`translate(${x} 0)`}>
      <g className="mb-rise is-1">
        <path d={PLATE} transform="translate(1 9)" fill={colors.side} stroke={colors.glow} strokeOpacity=".25" strokeWidth="9" strokeLinejoin="round" />
        <path d={PLATE} transform="translate(1 9)" fill={colors.side} stroke={colors.edge} strokeWidth="1.400" />
        <path d="M24 190 36 207Q38 212 44 212L240 203Q247 203 249 197V206Q247 212 241 212L45 221Q39 221 37 216L25 199Z" fill={colors.edge} fillOpacity=".5" />
        <path d={PLATE} fill={colors.plate} stroke={colors.edge} strokeWidth="2.800" strokeLinejoin="round" />
        <path d={PLATE} fill={colors.shine} />
        <path d={PLATE} transform="translate(5.700 6.800) scale(.96)" fill="none" stroke={colors.edge} strokeOpacity=".55" strokeWidth=".9" />
        <path d="M37 149 52 145 150 138 96 209 44 212Q38 212 36 207L24 190Z" fill="#fff" fillOpacity=".05" />
        <text x="188" y="170" className="mb-ghost" transform="rotate(-4 188 170)">01</text>
        <Streak x1={110} y1={208} x2={244} y2={202} thick={2} at={.62} />
        <Glint x={126} y={140} rx={26} ry={3.4} pink={gems} />
        <Medal x={62} y={180} size={21} place={1} />
        <g transform="rotate(-2.500 165 182)">
          <Fit x={gems ? 168 : 165} y={top} width={146} size={17.5} textAnchor="middle" className="mb-name">{row.name}</Fit>
          {lines.map((line, i) => <text key={i} x={gems ? 168 : 165} y={top + (i ? 32 : line.size + 2)} textAnchor="middle" className="mb-points" fontSize={line.size} fill={line.color}>{line.text}</text>)}
        </g>
      </g>
      <g className="mb-crown"><g transform={`translate(${gems ? 44 : 60} 121) rotate(${gems ? -3 : 2}) scale(.84)`}><Crown gems={gems} /></g></g>
      {row.own && <You x={218} y={141} label={label} />}
    </g>
  )
}
const You = ({ x, y }) => <g><rect x={x - 16} y={y - 8} width="32" height="14" rx="7" fill="#ffd75e" /><text x={x} y={y + 2.700} textAnchor="middle" className="mb-you">YOU</text></g>

function Row({ row, x, y, place }) {
  const pts = row.points !== undefined
  const lower = pts || row.gift > 0
  return (
    <g className={`mb-rise is-${place}`}>
      <g transform={`translate(${x} ${y})`}>
        <path d={ROW} fill="url(#mb-row)" stroke="url(#mb-row-edge)" strokeWidth="1.1" />
        <Medal x={63} y={20} size={17} place={place} />
        <Fit x={96} y={lower ? 17 : 25} width={row.own ? 112 : 152} size={15} className="mb-name">{row.name}</Fit>
        {lower && (
          <text x={96} y={33} className="mb-points" fontSize={pts ? 14.5 : 12} fill={pts ? '#dd9dff' : '#ffd75e'}>
            {pts ? `${nf(row.points)} pts` : gift(row)}{pts && row.gift > 0 && <tspan dx="6" fontSize="11" fill="#ffd75e">{`+${nf(row.gift)} gift`}</tspan>}
          </text>
        )}
        {row.own && <You x={234} y={12} />}
      </g>
    </g>
  )
}

const Open = ({ x, y }) => <g transform={`translate(${x} ${y})`} opacity=".5"><path d={ROW} fill="url(#mb-row)" stroke="url(#mb-row-edge)" strokeWidth="1.1" /><text x="143" y="25" textAnchor="middle" className="mb-name" fontSize="13">Open spot</text></g>

const FRAME = 'M10 84C10 56 24 45 45 39L104 23C112 20 126 20 132 31L136 36 222 32 356 21C367 20 371 26 376 35L391 45 407 37Q411 35 417 35H476C506 35 524 54 524 84V338C524 372 500 391 474 391L262 387.500 60 391C32 391 10 372 10 338Z'

const stops = (list) => list.map(([at, color, opacity]) => <stop key={at} offset={at} stopColor={color} stopOpacity={opacity} />)
const down = { x1: 0, y1: 0, x2: 0, y2: 1 }
const across = { x1: 0, y1: 0, x2: 1, y2: 1 }
const Defs = () => (
  <defs>
    <linearGradient id="mb-gold" {...down}>{stops([[0, '#fff4b4'], [.35, '#ffcb3d'], [.72, '#d98611'], [1, '#ffd665']])}</linearGradient>
    <linearGradient id="mb-gold-deep" {...down}>{stops([[0, '#f6ad25'], [.5, '#a85a07'], [1, '#ffcf52']])}</linearGradient>
    <linearGradient id="mb-gem" {...down}>{stops([[0, '#dd8bff'], [.5, '#8d24f0'], [1, '#4a0d9e']])}</linearGradient>
    <linearGradient id="mb-foot" {...across}>{stops([[0, '#a84bff'], [.5, '#5a17b8'], [1, '#2c0767']])}</linearGradient>
    <linearGradient id="mb-frame" x1="0" y1="0" x2="535" y2="400" gradientUnits="userSpaceOnUse">{stops([[0, '#8a3dff'], [.1, '#ffd977'], [.2, '#b8671a'], [.45, '#a44cff'], [.62, '#ffc255'], [.74, '#8a4a12'], [.88, '#ffe08a'], [1, '#a0560f']])}</linearGradient>
    <linearGradient id="mb-head" {...down}>{stops([[0, '#4a12a0'], [.16, '#2a0766'], [.3, '#16043a'], [1, '#14032f']])}</linearGradient>
    <linearGradient id="mb-corner" {...down}>{stops([[0, '#a855ff', .75], [.5, '#8f3dff', .4], [1, '#8f3dff', 0]])}</linearGradient>
    <linearGradient id="mb-bar" {...down}>{stops([[0, '#4a17a0'], [.35, '#1f0850'], [.75, '#1f0850'], [1, '#4a17a0']])}</linearGradient>
    <linearGradient id="mb-body" {...down}>{stops([[0, '#07011a'], [.6, '#0c0226'], [1, '#220652']])}</linearGradient>
    <linearGradient id="mb-inner" {...down}>{stops([[0, '#7a2ff0'], [.5, '#4e18a8'], [1, '#b455ff']])}</linearGradient>
    <linearGradient id="mb-bronze" {...across}>{stops([[0, '#8a4712'], [.4, '#4c220a'], [1, '#2b1006']])}</linearGradient>
    <linearGradient id="mb-violet" {...across}>{stops([[0, '#5e1fc0'], [.45, '#33097d'], [1, '#4a0fae']])}</linearGradient>
    <linearGradient id="mb-edge-gold" {...across}>{stops([[0, '#ffe493'], [.3, '#c26f16'], [.6, '#ffbf4d'], [1, '#ffe9a6']])}</linearGradient>
    <linearGradient id="mb-edge-pink" {...across}>{stops([[0, '#c27bff'], [.3, '#7a22ee'], [.6, '#d48aff'], [1, '#a13cff']])}</linearGradient>
    <radialGradient id="mb-shine-gold" cx=".8" cy="1" r=".75">{stops([[0, '#ffb347', .75], [.4, '#d9741c', .3], [1, '#d9741c', 0]])}</radialGradient>
    <radialGradient id="mb-shine-pink" cx=".82" cy="1" r=".75">{stops([[0, '#c95cff', .8], [.4, '#8f2bf5', .35], [1, '#8f2bf5', 0]])}</radialGradient>
    <linearGradient id="mb-row" {...down}>{stops([[0, '#2a0d57'], [.55, '#150434'], [1, '#22094f']])}</linearGradient>
    <linearGradient id="mb-row-edge" {...across}>{stops([[0, '#3e1a7a'], [.6, '#5b25b0'], [1, '#a55aff']])}</linearGradient>
    <linearGradient id="mb-foot-edge" x1="0" y1="0" x2="1" y2=".25">{stops([[0, '#ffc255'], [.1, '#a44cff'], [.9, '#9a40ff'], [1, '#ffc255']])}</linearGradient>
    <linearGradient id="mb-white" {...down}>{stops([[.2, '#ffffff'], [.62, '#d9ccff'], [1, '#b59df0']])}</linearGradient>
    <linearGradient id="mb-streak" x1="0" y1="0" x2="1" y2="0">{stops([[0, '#ff8a2a', 0], [.45, '#ffb24a'], [.68, '#fff3c4'], [1, '#ffb24a', 0]])}</linearGradient>
    <radialGradient id="mb-glint">{stops([[0, '#fffbe2'], [.25, '#ffd277', .85], [.6, '#ff9430', .25], [1, '#ff9430', 0]])}</radialGradient>
    <radialGradient id="mb-glint-pink">{stops([[0, '#ffffff'], [.25, '#efa9ff', .85], [.6, '#a63cff', .3], [1, '#a63cff', 0]])}</radialGradient>
    <linearGradient id="mb-metal-1" {...across}>{stops([[0, '#fff0a0'], [.5, '#e0951a'], [1, '#8f5208']])}</linearGradient>
    <linearGradient id="mb-face-1" {...across}>{stops([[0, '#ffe27a'], [.55, '#f7b32b'], [1, '#d88913']])}</linearGradient>
    <linearGradient id="mb-metal-2" {...across}>{stops([[0, '#ffffff'], [.5, '#a9a5bd'], [1, '#5c5875']])}</linearGradient>
    <linearGradient id="mb-face-2" {...across}>{stops([[0, '#f4f2fb'], [.55, '#c6c2d6'], [1, '#9b96b2']])}</linearGradient>
    <linearGradient id="mb-metal-3" {...across}>{stops([[0, '#ffd3a8'], [.5, '#c8682a'], [1, '#6f300d']])}</linearGradient>
    <linearGradient id="mb-face-3" {...across}>{stops([[0, '#f9ac6c'], [.55, '#dd7f3e'], [1, '#b65c20']])}</linearGradient>
  </defs>
)

function Column({ x, title, month, rows, colors, gems, mark }) {
  return (
    <g>
      {mark}
      <text x={x + (gems ? 97 : 105)} y="110" className="mb-heading">{title}</text>
      <text x={x + (gems ? 97 : 107)} y="123.500" className="mb-month">{month}</text>
      <Streak x1={x + 162} y1={124} x2={x + 238} y2={114} />
      {rows[1] ? <Row row={rows[1]} x={x} y={227} place={2} /> : <Open x={x} y={227} />}
      {rows[2] ? <Row row={rows[2]} x={x} y={273} place={3} /> : <Open x={x} y={273} />}
      {rows[0] ? <First row={rows[0]} x={x} colors={colors} gems={gems} /> : <Open x={x} y={160} />}
    </g>
  )
}

export function MonthlyBoardArt({ board, month, viewAll }) {
  const { games } = board
  return (
    <svg className="mb-art" viewBox="0 0 535 400" aria-hidden="true">
      <Defs />
      <path d={FRAME} fill="url(#mb-head)" stroke="#2b0d05" strokeWidth="9" strokeLinejoin="round" />
      <path d={FRAME} fill="url(#mb-head)" stroke="url(#mb-frame)" strokeWidth="6" strokeLinejoin="round" />
      <path d={FRAME} fill="none" stroke="#fff3c8" strokeOpacity=".55" strokeWidth=".9" strokeLinejoin="round" />
      <path d="M17 130C17 98 32 84 62 84H472C502 84 517 98 517 130V336C517 366 498 383 472 383L262 380 62 383C34 383 17 366 17 336Z" fill="url(#mb-body)" stroke="#9a3dff" strokeOpacity=".28" strokeWidth="9" />
      <path d="M17 130C17 98 32 84 62 84H472C502 84 517 98 517 130V336C517 366 498 383 472 383L262 380 62 383C34 383 17 366 17 336Z" fill="url(#mb-body)" stroke="url(#mb-inner)" strokeWidth="1.800" />
      <path d="M17 128C17 78 32 58 62 52 40 66 30 92 30 128" fill="url(#mb-corner)" />
      <path d="M517 128C517 96 506 76 486 70 500 86 506 104 506 128" fill="url(#mb-corner)" />
      <path d="M266.500 94h1V316h-1Z" fill="#8a3de0" />
      <Glint x={11} y={288} rx={4} ry={30} /><Glint x={524} y={250} rx={4} ry={26} /><Glint x={262} y={388} rx={60} ry={7} /><Glint x={425} y={35} rx={40} ry={4} />

      <g className="mb-title">
        <path d="M136 46 147 24 205 12Q216 10 213 18L204 36Q202 41 195 42L148 50Z" fill="#2d0870" stroke="url(#mb-edge-gold)" strokeWidth="2" strokeLinejoin="round" />
        {['is-under', 'is-over'].map((layer) => (
          <g key={layer}>
            <text x="146" y="43" className={`mb-p4p ${layer}`} transform="rotate(-7 146 43)" textLength="50" lengthAdjust="spacingAndGlyphs">P4P</text>
            <text x="151" y="74" className={`mb-word ${layer}`} transform="rotate(-5 151 74)" textLength="228" lengthAdjust="spacingAndGlyphs">LEADERBOARD</text>
          </g>
        ))}
        <Streak x1={178} y1={82} x2={352} y2={64} thick={2.600} at={.78} />
        <g fill="url(#mb-gem)" stroke="#e7b0ff" strokeWidth=".5"><path d="m394 32 4-11 9-4-1 9Z" /><path d="m381 31 2-5 3-2v4Z" /><path d="m372 74 5-6 5-1-3 6Z" /><path d="m361 77 3-4 3-1-2 4Z" /><path d="m126 40 2-6 6-3-1 7Z" /></g>
      </g>
      <Trophy />

      {viewAll && (
        <g>
          <rect x="408" y="48" width="98" height="28" rx="14" fill="#220755" stroke="url(#mb-foot-edge)" strokeWidth="1.6" />
          <text x="424" y="66.500" className="mb-all">View all</text>
          <path d="m489 57 5.500 5-5.500 5.500" fill="none" stroke="#ffc83d" strokeWidth="2.600" />
        </g>
      )}

      <Column x={0} title="Contributors" month={month} rows={board.contributors} colors={GOLD_LIST} mark={<g transform="translate(69 95) scale(.47)"><Crown /></g>} />
      <Column x={250} title="Free Points" month={month} rows={board.freePoints} colors={PINK_LIST} gems mark={<Star cx={324} cy={107} size={14.500} />} />

      <g className="mb-rise is-games">
        <rect x="30" y="324" width="474" height="52" rx="25" fill="url(#mb-bar)" stroke="url(#mb-foot-edge)" strokeWidth="2" />
        <Glint x={270} y={325} rx={50} ry={5} pink /><Glint x={130} y={376} rx={36} ry={4} pink /><Glint x={60} y={326} rx={22} ry={4} />
        <Fit x={54} y={355} width={166} size={14.500} className="mb-free">{`FREE GAMES · ${month.toUpperCase()}`}</Fit>
        <path d="m228 362 9-25M331 337v24M407 337v24" stroke="#c98a2a" strokeWidth="1" />
        {[[281, games.won, 'Points won'], [369, games.players, 'Players'], [450, games.claimed, 'Claimed']].map(([x, value, label]) => (
          <g key={label}><Fit x={x} y={348} width={72} size={17} textAnchor="middle" className="mb-figure">{nf(value)}</Fit><text x={x} y={361.500} textAnchor="middle" className="mb-label">{label}</text></g>
        ))}
      </g>
    </svg>
  )
}

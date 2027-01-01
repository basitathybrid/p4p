import { staffPath, staffToken } from '../../staffRole'
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dragonPicture from '../../assets/dragon/request.png'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { useRefreshes } from '../../live'
import { axisMoney, axisTicks, beforeText, changeText, count, labelPlaces, money, pointText, pointTitle, rangeText, ringParts, share } from '../../roomNumbers'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { StaffTitle } from '../ui/PageTitle'
import { Popup } from '../ui/Popup'
import { TierPicture } from '../ui/TierPicture'
import './GameCredit.css'
import './SupervisorAnalytics.css'

// The Analytics page in Damian's design (2026-12-30): what players spent and what they were given,
// next to the same length of time before. Only for the room's master account; a grandmaster picks
// one game room or all of them. The numbers come from server/roomAnalytics.js.
const RANGES = [['today', 'Today'], ['7', '7 Days'], ['30', '30 Days'], ['90', '90 Days']]
const SPENDERS_SHOWN = 5

// Filled pictures in the page's purple. Drawn on 32 x 32.
const GLYPHS = {
  spend: <><ellipse cx="20" cy="6" rx="9" ry="3.600" /><path d="M11 8.600c1.500 2 5 3 9 3s7.500-1 9-3v3.200c0 2-4 3.600-9 3.600-1 0-2-.1-3-.2-1.200-1.600-3.400-2.700-6-3.200zM19 17.800c3.900.1 8-.9 10-3v3.200c0 1.900-3.700 3.500-8.500 3.600zM20.500 24.100c3.500-.1 7-1.100 8.500-2.900v3.200c0 1.900-3.700 3.500-8.500 3.600z" /><ellipse cx="10" cy="16" rx="8" ry="3.200" /><path d="M2 18.500c1.400 1.700 4.500 2.700 8 2.700s6.600-1 8-2.700v3c0 1.800-3.600 3.200-8 3.200s-8-1.400-8-3.200zM2 24.300c1.400 1.700 4.500 2.700 8 2.700s6.600-1 8-2.700v2.500C18 28.600 14.400 30 10 30s-8-1.400-8-3.200z" /></>,
  active: <><circle cx="12" cy="9.500" r="6" /><path d="M1.500 27c0-6 4.300-9.500 10.500-9.500S22.500 21 22.500 27z" /><circle cx="23.500" cy="12" r="4.200" /><path d="M21 17.800c5.500-1.200 9.800 2 9.800 7.700h-6c-.2-3.200-1.500-5.900-3.800-7.700z" /></>,
  points: <path fillRule="evenodd" d="M16 1.500a14.500 14.500 0 1 0 0 29 14.500 14.500 0 0 0 0-29zm0 3.500a11 11 0 1 1 0 22 11 11 0 0 1 0-22zm0 2.800 2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />,
  cashback: <><path d="M16 2a14 14 0 0 1 10.600 4.900L29.500 4v9h-9l3.500-3.500A10.200 10.200 0 0 0 5.900 14H2A14 14 0 0 1 16 2zM16 30a14 14 0 0 1-10.600-4.900L2.500 28v-9h9L8 22.500A10.200 10.200 0 0 0 26.100 18H30a14 14 0 0 1-14 12z" /><path d="M14.900 9h2.200v1.500c1.900.3 3 1.400 3.200 3h-2.400c-.2-.7-.8-1.100-1.800-1.100s-1.700.4-1.700 1.100c0 .8.900 1 2.300 1.300 2 .4 3.900 1.100 3.900 3.300 0 1.700-1.300 3-3.500 3.300V23h-2.200v-1.600c-2.200-.3-3.500-1.600-3.600-3.400h2.500c.1.900.9 1.500 2.200 1.500s2-.5 2-1.300c0-.9-1-1.100-2.500-1.400-2-.4-3.700-1.100-3.700-3.200 0-1.600 1.200-2.800 3.100-3.100z" /></>,
  rewards: <path d="M10.500 2C7.600 2 6 3.800 6 5.900c0 .8.200 1.500.6 2.100H3.500C2.700 8 2 8.700 2 9.500v4c0 .8.700 1.500 1.500 1.500h11V8h3v7h11c.8 0 1.500-.7 1.500-1.500v-4c0-.8-.7-1.500-1.500-1.500h-3.100c.4-.6.6-1.300.6-2.100C26 3.800 24.400 2 21.500 2 18.900 2 17 4 16 6.200 15 4 13.100 2 10.500 2zm.2 2.800c1.400 0 2.600 1.300 3.400 3.200h-3.600C9.300 8 8.800 7.200 8.800 6.300s.7-1.500 1.900-1.500zm10.600 0c1.200 0 1.900.6 1.900 1.500S22.700 8 21.500 8h-3.600c.8-1.900 2-3.200 3.400-3.200zM4 17.500h10.500V30H6c-1.100 0-2-.9-2-2zM17.500 17.500H28V28c0 1.100-.9 2-2 2h-8.500z" />,
  joined: <><circle cx="12.500" cy="9.500" r="6.500" /><path d="M1.500 28c0-6.500 4.500-10 11-10s11 3.500 11 10zM25 8h2.600v3.900h3.900v2.600h-3.900v3.900H25v-3.900h-3.900v-2.600H25z" /></>,
  average: <><rect x="3" y="18" width="7" height="12" rx="1.800" /><rect x="12.500" y="10.500" width="7" height="19.500" rx="1.800" /><rect x="22" y="2" width="7" height="28" rx="1.800" /></>,
  redeemed: <path fillRule="evenodd" d="M4 6h24c1.100 0 2 .9 2 2v4.500a3.500 3.500 0 0 0 0 7V24c0 1.100-.9 2-2 2H4c-1.100 0-2-.9-2-2v-4.500a3.500 3.500 0 0 0 0-7V8c0-1.100.9-2 2-2zm12 3.700-1.900 3.900-4.300.6 3.100 3-.7 4.300 3.800-2 3.800 2-.7-4.300 3.100-3-4.300-.6z" />,
  trophy: <path fillRule="evenodd" d="M8.500 2h15v2.500H30c0 6-2.300 10.300-7.200 11.200-1.200 1.900-2.800 3.200-4.800 3.700V24h3.500c1.100 0 2 .9 2 2v3.500h-15V26c0-1.100.9-2 2-2H14v-4.600c-2-.5-3.600-1.800-4.800-3.700C4.300 14.800 2 10.500 2 4.500h6.500zm0 5H4.800c.4 3 1.500 5 3.300 5.800.2-1.800.4-3.800.4-5.800zm15 0c0 2 .2 4 .4 5.800 1.800-.8 2.900-2.800 3.300-5.800z" />,
  crown: <><path d="M2 8.500 9.500 14 16 3.500 22.500 14 30 8.500 27 23H5z" /><rect x="5" y="25" width="22" height="4" rx="1.500" /><circle cx="2.500" cy="7" r="1.800" /><circle cx="16" cy="3.500" r="1.900" /><circle cx="29.500" cy="7" r="1.800" /></>,
}
const Glyph = ({ name }) => <svg className="an-glyph" viewBox="0 0 32 32" aria-hidden="true">{GLYPHS[name]}</svg>

const TILES = [['spend', 'Total Spend', money], ['active', 'Active Customers', count], ['points', 'Points Distributed', count], ['cashback', 'Cashback Distributed', money]]
const SMALL = [['rewards', 'Rewards', money], ['joined', 'New', count], ['average', 'Avg. Spend', money], ['redeemed', 'Redeemed', money]]

function Change({ change, before, bare = false }) {
  const found = changeText(change)
  if (!found) return bare ? null : <em className="an-change is-same">No earlier numbers</em>
  return (
    <em className={`an-change is-${found.tone}`}>
      {found.tone !== 'same' && !bare && <svg viewBox="0 0 16 14" aria-hidden="true"><path d="M8 0 1 7l2.200 2.200L6.400 6v8h3.200V6l3.200 3.200L15 7z" /></svg>}
      {bare ? `(${found.text})` : found.text}<span className="sr-only"> compared with {before}</span>
    </em>
  )
}

function Card({ glyph, title, note, side, onViewAll, className = '', children }) {
  const id = useId()
  return (
    <section className={`an-card ${className}`} aria-labelledby={id}>
      <div className="an-head">
        <Glyph name={glyph} />
        <h2 id={id}>{title}{note && <small> ({note})</small>}</h2>
        {side}
        {onViewAll && <button type="button" className="an-all" onClick={onViewAll}>View All<span className="sr-only"> {title}</span><Icon name="chevron" /></button>}
      </div>
      {children}
    </section>
  )
}

// The room a chart has, so its text keeps its size on every screen.
function useSize() {
  const ref = useRef(null)
  const [size, setSize] = useState([0, 0])
  useEffect(() => {
    const measure = () => setSize([ref.current?.clientWidth || 0, ref.current?.clientHeight || 0])
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, ...size]
}

function TrendChart({ trend, label }) {
  const [box, width, height] = useSize()
  const [picked, setPicked] = useState(null)
  const { unit, points } = trend
  useEffect(() => setPicked(null), [trend])
  const highest = Math.max(...points.map((point) => point.amount))
  const ticks = axisTicks(highest)
  const top = ticks[ticks.length - 1]
  const names = ticks.map((tick) => axisMoney(tick, top))
  const area = { left: Math.max(...names.map((name) => name.length)) * 7.2 + 10, right: width - 14, top: 10, bottom: height - 26 }
  const x = (index) => (points.length === 1 ? (area.left + area.right) / 2 : area.left + 6 + (index * (area.right - area.left - 6)) / (points.length - 1))
  const y = (amount) => area.bottom - (amount / top) * (area.bottom - area.top)
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point.amount).toFixed(1)}`).join('')
  const places = labelPlaces(points.length, Math.max(2, Math.min(7, Math.floor((area.right - area.left) / 62))))
  const dots = (area.right - area.left) / points.length >= 9
  const pick = (event) => {
    const { left } = box.current.getBoundingClientRect()
    const spot = (event.clientX - left - x(0)) / Math.max(1, x(points.length - 1) - x(0))
    setPicked(Math.max(0, Math.min(points.length - 1, Math.round(spot * (points.length - 1)))))
  }
  const step = (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!move) return
    event.preventDefault()
    setPicked((now) => (now === null ? points.length - 1 : Math.max(0, Math.min(points.length - 1, now + move))))
  }
  const shown = picked === null ? null : points[picked]
  return (
    <div className="an-chart" ref={box} role="group" aria-label={label} tabIndex={0} onKeyDown={step} onBlur={() => setPicked(null)}
      onPointerDown={pick} onPointerMove={pick} onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPicked(null) }}>
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          <defs><linearGradient id="an-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#c13bff" stopOpacity=".72" /><stop offset="1" stopColor="#7a16d8" stopOpacity=".16" /></linearGradient></defs>
          {ticks.map((tick, index) => (
            <g key={tick}><line className="an-grid" x1={area.left} x2={area.right} y1={y(tick)} y2={y(tick)} /><text className="an-axis" x={area.left - 8} y={y(tick) + 4} textAnchor="end">{names[index]}</text></g>
          ))}
          {places.map((place, index) => (
            <text key={place} className="an-axis" x={index === places.length - 1 && places.length > 1 ? area.right + 10 : x(place)} y={height - 6}
              textAnchor={places.length === 1 ? 'middle' : index === 0 ? 'start' : index === places.length - 1 ? 'end' : 'middle'}>{pointText(points[place].at, unit)}</text>
          ))}
          {points.length > 1 && <path fill="url(#an-area)" d={`${line}L${x(points.length - 1)} ${area.bottom}L${x(0)} ${area.bottom}Z`} />}
          <path className="an-line" d={line} />
          {(dots || points.length === 1) && points.map((point, index) => <circle key={point.at} className="an-dot" cx={x(index)} cy={y(point.amount)} r={points.length > 40 ? 2.5 : 3.5} />)}
          {shown && <><line className="an-cross" x1={x(picked)} x2={x(picked)} y1={area.top} y2={area.bottom} /><circle className="an-dot is-picked" cx={x(picked)} cy={y(shown.amount)} r="5.500" /></>}
        </svg>
      )}
      {shown && (
        <div className="an-tip" role="status" style={{ left: Math.max(70, Math.min(width - 70, x(picked))), top: y(shown.amount) > 74 ? y(shown.amount) - 62 : y(shown.amount) + 16 }}>
          <strong>{money(shown.amount)}</strong><span>{pointTitle(shown.at, unit)}</span>
        </div>
      )}
    </div>
  )
}

function Spenders({ list, manyRooms, onOpen, start = 0 }) {
  return (
    <ol className="an-spenders">
      {list.map((row, index) => {
        const place = start + index + 1
        const inside = (
          <>
            <b className={`an-place${place <= 3 ? ` is-${place}` : ''}`}>{place}</b>
            <span className="an-medal"><TierPicture tier={row.tier} /></span>
            <span className="an-who"><strong>{row.name}</strong><span><i className={`an-tier is-${row.tier.toLowerCase()}`}>{row.tier}</i>{manyRooms && <small>{row.room}</small>}</span></span>
            <span className="an-sum"><strong>{money(row.spend)}</strong><small>{count(row.points)} pts</small></span>
            {row.phone ? <Icon name="chevron" className="an-go" /> : <span className="an-go" />}
          </>
        )
        // Rows of other game rooms have no player page to open here.
        return <li key={`${place}-${row.name}`}>{row.phone ? <button type="button" onClick={() => onOpen(row.phone)}>{inside}</button> : <div>{inside}</div>}</li>
      })}
    </ol>
  )
}

const TIER_COLORS = { Diamond: '#35b4f5', Gold: '#f2b41c', Silver: '#9fb2dc', Bronze: '#d9713a' }

function TierRing({ tiers, members }) {
  const [picked, setPicked] = useState(null)
  const parts = ringParts(tiers.map((row) => row.members))
  const round = 2 * Math.PI * 41
  const shown = tiers.find((row) => row.tier === picked)
  return (
    <div className="an-tiers">
      <div className="an-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {!members && <circle cx="50" cy="50" r="41" className="an-ring-empty" />}
          {tiers.map((row, index) => (
            <circle key={row.tier} cx="50" cy="50" r="41" stroke={TIER_COLORS[row.tier]} className={picked && picked !== row.tier ? 'is-quiet' : undefined}
              strokeDasharray={`${parts[index][1] * round} ${round}`} strokeDashoffset={-parts[index][0] * round}
              onPointerEnter={() => setPicked(row.tier)} onPointerLeave={() => setPicked(null)} />
          ))}
        </svg>
        <p><strong>{count(shown ? shown.members : members)}</strong><span>{shown ? shown.tier : members === 1 ? 'Member' : 'Members'}</span></p>
      </div>
      <ul>
        {tiers.map((row) => (
          <li key={row.tier} className={picked === row.tier ? 'is-picked' : undefined} onPointerEnter={() => setPicked(row.tier)} onPointerLeave={() => setPicked(null)}>
            <i style={{ background: TIER_COLORS[row.tier] }} aria-hidden="true" /><TierPicture tier={row.tier} /><span>{row.tier}</span><b>{count(row.members)}</b><small>({share(row.members, members)})</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Controls({ range, setRange, dates, setDates, data, room, setRoom }) {
  const [choosing, setChoosing] = useState(false)
  const [from, setFrom] = useState(dates.from)
  const [to, setTo] = useState(dates.to)
  const today = data?.today
  const wrong = !from || !to ? 'Choose both days.' : from > to ? 'The first day must be before the last one.' : ''
  const openCustom = () => {
    setFrom((now) => now || data?.period.from || '')
    setTo((now) => now || data?.period.to || '')
    setChoosing((now) => !now)
  }
  return (
    <div className="an-controls">
      <div className="an-ranges" role="group" aria-label="Period">
        {RANGES.map(([key, label]) => <button key={key} type="button" aria-pressed={range === key} onClick={() => { setRange(key); setChoosing(false) }}>{label}</button>)}
        <button type="button" aria-pressed={range === 'custom'} aria-expanded={choosing} onClick={openCustom}>Custom<Icon name="calendar" /></button>
      </div>
      {data?.rooms.length > 1 && (
        <label className="an-room">
          <Icon name="layers" /><span className="sr-only">Game room</span>
          <select value={String(room || data.room)} onChange={(event) => setRoom(event.target.value)}>
            <option value="all">All Gamerooms</option>
            {data.rooms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <Icon name="chevron-down" />
        </label>
      )}
      {choosing && (
        <form className="an-dates" onSubmit={(event) => { event.preventDefault(); if (wrong) return; setDates({ from, to }); setRange('custom'); setChoosing(false) }}>
          <label><span>From</span><input type="date" value={from} max={today} onChange={(event) => setFrom(event.target.value)} /></label>
          <label><span>To</span><input type="date" value={to} max={today} onChange={(event) => setTo(event.target.value)} /></label>
          <button type="submit" disabled={Boolean(wrong)}>Show</button>
          {wrong && from && to && <p role="alert">{wrong}</p>}
        </form>
      )}
    </div>
  )
}

function ViewAll({ what, data, title, onOpen, onClose }) {
  const manyRooms = data.room === 'all'
  return (
    <Popup className="an-popup" labelledBy="an-popup-title" onClose={onClose}>
      <h2 id="an-popup-title">{title}</h2>
      <p className="an-popup-note">{rangeText(data.period)}</p>
      {what === 'spenders' && <Spenders list={data.spenders} manyRooms={manyRooms} onOpen={onOpen} />}
      {what === 'tiers' && (
        <table className="an-table">
          <thead><tr><th scope="col">Tier now</th><th scope="col">Members</th><th scope="col">Active</th><th scope="col">Spend</th></tr></thead>
          <tbody>{data.tiers.map((row) => <tr key={row.tier}><th scope="row"><TierPicture tier={row.tier} />{row.tier}</th><td>{count(row.members)}</td><td>{count(row.active)}</td><td>{money(row.spend)}</td></tr>)}</tbody>
        </table>
      )}
      {what === 'rewards' && (data.rewards.parts.length === 0 ? <p className="gc-muted">Nothing was given in these days.</p> : (
        <ul className="an-parts">
          {data.rewards.parts.map((part) => (
            <li key={part.key}>
              <span>{part.label}{part.points !== null && <small>{count(part.points)} pts</small>}</span><b>{money(part.dollars)}</b>
              <i aria-hidden="true"><i style={{ width: `${data.rewards.value ? Math.max(1, (part.dollars / data.rewards.value) * 100) : 0}%` }} /></i>
            </li>
          ))}
          <li className="is-total"><span>Total Rewards Expense</span><b>{money(data.rewards.value)}</b></li>
        </ul>
      ))}
    </Popup>
  )
}

function Numbers() {
  const navigate = useNavigate()
  const [range, setRange] = useState('30')
  const [dates, setDates] = useState({ from: '', to: '' })
  const [room, setRoom] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [viewing, setViewing] = useState('')
  const refreshes = useRefreshes()

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ range, ...(range === 'custom' ? dates : {}), ...(room ? { room } : {}) })
    setLoading(true)
    fetch(`${config.REST_API.RoomNumbers}?${params}`, { cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${staffToken()}` } })
      .then(async (response) => {
        const result = await response.json().catch(() => null)
        if (!response.ok) throw new Error(result?.message || 'Unable to load the numbers. Please try again.')
        setData(result)
        setError('')
        setLoading(false)
      })
      .catch((problem) => { if (!controller.signal.aborted) { setError(problem.message); setLoading(false) } })
    return () => controller.abort()
  }, [range, dates, room, refreshes])

  const openPlayer = (phone) => navigate(staffPath('/supervisor/customers'), { state: { phone } })
  const preset = RANGES.find(([key]) => key === data?.period.key)?.[1]
  const periodName = !data ? '' : preset === 'Today' ? 'Today' : preset ? `Last ${preset}` : rangeText(data.period)
  const before = data ? beforeText(data.period) : ''
  const titles = { spenders: 'Top Spenders', tiers: 'Membership Tiers', rewards: 'Rewards Breakdown' }

  return (
    <div className="an-page">
      <svg className="an-defs" aria-hidden="true"><defs><linearGradient id="an-purple" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f0b4ff" /><stop offset="1" stopColor="#9a35f5" /></linearGradient></defs></svg>
      <Controls {...{ range, setRange, dates, setDates, data, room, setRoom }} />
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {!data ? !error && <p className="gc-muted">Loading…</p> : (
        <div className={`an-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
          <p className="an-period"><b>{rangeText(data.period)}</b> <span>compared with {before}</span></p>
          <dl className="an-tiles">
            {TILES.map(([key, label, write]) => (
              <div key={key}><Glyph name={key} /><dt>{label}</dt><dd><strong>{write(data.totals[key].value)}</strong><Change change={data.totals[key].change} before={before} /></dd></div>
            ))}
          </dl>
          <dl className="an-tiles is-small">
            {SMALL.map(([key, label, write]) => <div key={key}><Glyph name={key} /><dt>{label}</dt><dd><strong>{write(data.totals[key].value)}</strong></dd></div>)}
          </dl>
          <div className="an-cards">
            <Card glyph="average" title="Customer Spend Trend" className="is-trend"
              side={<p className="an-total">Total: <b>{money(data.totals.spend.value)}</b> <Change change={data.totals.spend.change} before={before} bare /></p>}>
              <TrendChart trend={data.trend} label={`Customer spend, ${rangeText(data.period)}. Use the left and right arrow keys to read it.`} />
            </Card>
            <Card glyph="trophy" title="Top Spenders" note={periodName} onViewAll={data.spenders.length > 0 ? () => setViewing('spenders') : undefined}>
              {data.spenders.length === 0 ? <p className="gc-muted">No deposits in these days.</p>
                : <Spenders list={data.spenders.slice(0, SPENDERS_SHOWN)} manyRooms={data.room === 'all'} onOpen={openPlayer} />}
            </Card>
            <Card glyph="crown" title="Membership Tiers" onViewAll={() => setViewing('tiers')}><TierRing tiers={data.tiers} members={data.members} /></Card>
            <Card glyph="rewards" title="Rewards Breakdown" onViewAll={() => setViewing('rewards')}>
              <div className="an-expense">
                <p><span>Total Rewards Expense</span><strong>{money(data.rewards.value)}</strong></p>
                <p><span>Rewards-to-Spend Ratio</span><strong>{data.rewards.ratio === null ? '–' : `${data.rewards.ratio}%`}</strong></p>
              </div>
            </Card>
          </div>
          <details className="an-help">
            <summary><Icon name="info" />What the numbers mean</summary>
            <ul>
              <li><b>Total Spend</b>: completed deposits before PayFe&apos;s fees, from players who signed up.</li>
              <li><b>Active Customers</b>: players with at least one deposit in these days. <b>Avg. Spend</b> is the spend for each of them.</li>
              <li><b>Points Distributed</b>: all free points given. <b>Rewards</b> is what those points are worth in dollars.</li>
              <li><b>Cashback</b> is counted on its own, not in the points.</li>
              <li><b>New</b>: players who signed up. <b>Redeemed</b>: claims that staff completed.</li>
              <li><b>Total Rewards Expense</b>: rewards, cashback and Birthday Freeplay together.</li>
              <li>Days run from midnight to midnight, US Eastern. Membership Tiers shows today’s tiers.</li>
            </ul>
          </details>
        </div>
      )}
      {viewing && data && <ViewAll what={viewing} title={titles[viewing]} data={data} onOpen={openPlayer} onClose={() => setViewing('')} />}
    </div>
  )
}

export function SupervisorAnalyticsPage() {
  const isMaster = useMasterAccess()
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact an-hero">
        <div className="page-header-title-wrap"><StaffTitle picture="analytics">Analytics</StaffTitle><p>Customer Activity • Spending • Rewards • Growth</p></div>
        <img src={dragonPicture} alt="" />
      </div>
      {isMaster === false
        ? <p className="staff-view-only-note"><Icon name="lock" /> Only the master account can see the numbers.</p>
        : isMaster && <Numbers />}
    </AppLayout>
  )
}

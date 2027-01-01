import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import dragonPicture from '../../assets/dragon/request.png'
import { useMasterAccess } from '../../bannerAccess'
import config from '../../config'
import { beforeText, count, money, periodName, rangeText, ringParts, share } from '../../roomNumbers'
import { useNumbers, useOpenPlayer } from '../../useNumbers'
import { AppLayout } from '../layout/AppLayout'
import { Card, Change, Controls, Glyph, TrendChart } from '../ui/AnalyticsParts'
import { Icon } from '../ui/Icon'
import { OnlineNow } from '../ui/OnlineNow'
import { StaffTitle } from '../ui/PageTitle'
import { Popup } from '../ui/Popup'
import { TierPicture } from '../ui/TierPicture'
import { MiniGameNumbers } from './MiniGameNumbers'
import './GameCredit.css'
import './SupervisorAnalytics.css'

// The Analytics page in Damian's design (2026-12-30): what players spent and what they were given,
// next to the same length of time before. Only for the room's master account; a grandmaster picks
// one game room or all of them, and has the mini games as a second view. The numbers come from server/roomAnalytics.js.
const SPENDERS_SHOWN = 5

const TILES = [['spend', 'Total Spend', money], ['active', 'Active Customers', count], ['points', 'Points Distributed', count], ['cashback', 'Cashback Distributed', money]]
const SMALL = [['rewards', 'Rewards', money], ['joined', 'New', count], ['average', 'Avg. Spend', money], ['redeemed', 'Redeemed', money]]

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

function Numbers({ chosen, onOwner }) {
  const [room, setRoom] = useState('')
  const [viewing, setViewing] = useState('')
  const openPlayer = useOpenPlayer()
  const { data, error, loading } = useNumbers(config.REST_API.RoomNumbers, chosen, room)
  useEffect(() => { if (data) onOwner(data.owner) }, [data, onOwner])
  const before = data ? beforeText(data.period) : ''
  const titles = { spenders: 'Top Spenders', tiers: 'Membership Tiers', rewards: 'Rewards Breakdown' }

  return (
    <>
      <Controls {...chosen} data={data} room={room} setRoom={setRoom} />
      {data && <OnlineNow room={room || data.room} onOpen={openPlayer} />}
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
            <Card glyph="trophy" title="Top Spenders" note={periodName(data.period)} onViewAll={data.spenders.length > 0 ? () => setViewing('spenders') : undefined}>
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
              <li><b>Online Now</b>: players with the app open on their screen at this moment, and for how long. Someone who closes it goes after about a minute.</li>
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
    </>
  )
}

// The same days stay chosen when a grandmaster goes from one view to the other.
function Views() {
  const [params, setParams] = useSearchParams()
  const games = params.get('view') === 'games'
  const [range, setRange] = useState('30')
  const [dates, setDates] = useState({ from: '', to: '' })
  const [owner, setOwner] = useState(false)
  const chosen = { range, setRange, dates, setDates }
  return (
    <div className="an-page">
      <svg className="an-defs" aria-hidden="true"><defs><linearGradient id="an-purple" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f0b4ff" /><stop offset="1" stopColor="#9a35f5" /></linearGradient></defs></svg>
      {(owner || games) && (
        <div className="an-views" role="group" aria-label="Numbers of">
          <button type="button" aria-pressed={!games} onClick={() => setParams({}, { replace: true })}><Glyph name="average" />Game Room</button>
          <button type="button" aria-pressed={games} onClick={() => setParams({ view: 'games' }, { replace: true })}><Glyph name="games" />Mini Games</button>
        </div>
      )}
      {games ? <MiniGameNumbers chosen={chosen} /> : <Numbers chosen={chosen} onOwner={setOwner} />}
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
        : isMaster && <Views />}
    </AppLayout>
  )
}

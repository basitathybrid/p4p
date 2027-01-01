import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { formatMoney, formatPoints } from '../../promos'
import { useRoomFeatures } from '../../roomFeatures'
import { staffToken } from '../../staffRole'
import { AppLayout } from '../layout/AppLayout'
import { MonthlyBoardPopup } from '../ui/MonthlyBoard'
import { StaffTitle, TilePicture } from '../ui/PageTitle'
import './GameCredit.css'
import './Promos.css'
import './SupervisorDailySpin.css'
import './SupervisorMonthlyBoard.css'

const LISTS = [['contributors', 'Contributors', 'Sent the most money in the month'], ['free_points', 'Free Points', 'Collected the most points in the month']]
const PLACES = ['1st', '2nd', '3rd']
const STATUS = { given: 'Points given', held: 'Waiting for the player to unlock free rewards', none: 'No points' }
const NOBODY = ['First player', 'Second player', 'Third player']
const toDraft = (settings) => Object.fromEntries(LISTS.map(([key]) => [key, settings ? settings[key].map(String) : ['', '', '']]))
const inWords = (day, options) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })
const monthText = (month) => inWords(`${month}-15`, { month: 'long', year: 'numeric' })
const valueText = (list, value) => (list === 'contributors' ? formatMoney(value) : `${formatPoints(value)} points`)

async function request(body) {
  const response = await fetch(config.REST_API.MonthlyBoard, {
    cache: 'no-store', method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${staffToken()}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

function Gifts({ data, onSaved }) {
  const [draft, setDraft] = useState(() => toDraft(data.settings))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [preview, setPreview] = useState(false)
  const all = LISTS.flatMap(([key]) => draft[key])
  const total = all.reduce((sum, points) => sum + Number(points), 0)
  const worth = (points) => formatMoney(Math.round((Number(points) / data.pointsPerDollar) * 100) / 100)
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(data.settings))
  const tooMuch = all.some((points) => Number(points) > data.most)
  const first = inWords(data.next, { month: 'long', day: 'numeric' })
  const change = (list, index, text) => {
    setStatus('')
    setError('')
    setDraft((current) => ({ ...current, [list]: current[list].map((points, i) => (i === index ? text.replace(/\D/g, '').slice(0, 9) : points)) }))
  }
  const save = async (event) => {
    event.preventDefault()
    if (!dirty || saving || tooMuch || all.includes('')) return
    setSaving(true)
    setError('')
    try {
      const saved = await request(Object.fromEntries(LISTS.map(([key]) => [key, draft[key].map(Number)])))
      onSaved(saved)
      setDraft(toDraft(saved.settings))
      setStatus(`Saved. Players see the next leaderboard from ${first}.`)
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setSaving(false)
    }
  }
  const sample = (list) => PLACES.map((_, index) => {
    const row = data.now[list][index]
    return { place: index + 1, name: row?.name || NOBODY[index], gift: Number(draft[list][index]), own: false, ...(list === 'free_points' ? { points: row?.value || 0 } : {}) }
  })

  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
      <div className="pm-head">
        <TilePicture name="trophy" className="is-row" />
        <div><h2>Points for the six winners</h2><p className={data.settings ? 'is-on' : 'is-waiting'}>{data.settings ? `On. Next: ${first}` : 'Not started. Save the points to start it.'}</p></div>
      </div>
      <p className="pm-about">On the 1st of every month, players see the best of the month before when they open the app. The six winners get these points by themselves.</p>
      <form onSubmit={save} noValidate>
        {LISTS.map(([key, title, about]) => (
          <fieldset className="pm-choice mbs-list" key={key}>
            <legend>{title}</legend>
            <small>{about}</small>
            <div className="mbs-places">
              {PLACES.map((place, index) => (
                <label key={place}>
                  <b>{place}</b>
                  <span className="gc-money"><input inputMode="numeric" placeholder="0" aria-label={`Points for ${place} place, ${title}`} value={draft[key][index]} onChange={(event) => change(key, index, event.target.value)} /></span>
                  <small>{worth(draft[key][index] || 0)}</small>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <p className="pm-cost">All six together: {formatPoints(total)} points a month, worth {worth(total)}.</p>
        {tooMuch && <p className="gc-error" role="alert">One place can get up to {formatPoints(data.most)} points.</p>}
        {status && <div className="status-banner success" role="status">{status}</div>}
        {error && <p className="gc-error" role="alert">{error}</p>}
        <div className="pm-actions">
          <button type="submit" className="gc-primary" disabled={!dirty || saving || tooMuch || all.includes('')}>{saving ? 'Saving…' : data.settings ? 'Save changes' : 'Save and start'}</button>
          <button type="button" className="gc-secondary" onClick={() => setPreview(true)}>See the pop-up</button>
        </div>
        {data.settings?.updatedBy && <p className="gc-muted gc-small">Last changed by {data.settings.updatedBy}</p>}
      </form>
      {preview && <MonthlyBoardPopup board={{ month: data.month, contributors: sample('contributors'), freePoints: sample('free_points'), games: data.now.games, given: 0, held: 0 }} onClose={() => setPreview(false)} />}
    </section>
  )
}

const Rows = ({ list, rows, past }) => (rows.length === 0 ? <p className="gc-muted">Nobody yet.</p> : (
  <ol className="mbs-rows">
    {rows.map((row, index) => <li key={index}><i>{row.place || index + 1}</i><span>{row.name}{past && <small className={`is-${row.status}`}>{STATUS[row.status]}</small>}</span><b>{valueText(list, row.value)}{past && row.points > 0 && <small>+{formatPoints(row.points)} points</small>}</b></li>)}
  </ol>
))

function Standing({ data }) {
  const months = [...new Set(data.past.map((row) => row.month))]
  return (
    <section className="supervisor-audit-panel card-light gc-supervisor pm-card">
      <div className="pm-head"><TilePicture name="points" className="is-row" /><div><h2>{monthText(data.month)} so far</h2><p>Players never see how much money was sent</p></div></div>
      {LISTS.map(([key, title]) => <div key={key}><h3 className="sp-heading">{title}</h3><Rows list={key} rows={data.now[key]} /></div>)}
      {months.map((month) => (
        <details className="mbs-past" key={month} open={month === months[0]}>
          <summary>Winners of {monthText(month)}</summary>
          {LISTS.map(([key, title]) => <div key={key}><h3 className="sp-heading">{title}</h3><Rows list={key} rows={data.past.filter((row) => row.month === month && row.list === key)} past /></div>)}
        </details>
      ))}
    </section>
  )
}

// Only the grandmaster: how many points the six winners of a month get, and who leads now.
export function SupervisorMonthlyBoardPage() {
  const { platformOwner } = useRoomFeatures('supervisor')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => request().then((result) => { setData(result); setError('') }).catch((problem) => setError(problem.message)), [])
  useEffect(() => { if (platformOwner) load() }, [load, platformOwner])
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="trophy">Monthly Leaderboard</StaffTitle></div>
      {platformOwner === false && <p className="gc-muted">Only the grandmaster can open this page.</p>}
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {data ? <div className="pm-grid"><Gifts data={data} onSaved={setData} /><Standing data={data} /></div> : platformOwner !== false && !error && <p className="gc-muted">Loading…</p>}
    </AppLayout>
  )
}

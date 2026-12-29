import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { contestDays, countdown, isLocked, isTv, neededText, officialRules, prizeName, qualifiedPoints, shortDay } from '../../championship'
import { referralLink } from '../../referrals'
import { useNow } from '../../useNow'
import { useRemembered } from '../../useRemembered'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { Icon } from '../ui/Icon'
import { Prize } from '../ui/Prize'
import './Championship.css'
import { useRefreshes } from '../../live'

const RELOAD_MS = 60000

function Clock({ data }) {
  const now = useNow(10000)
  const clock = data.state === 'over' ? null : countdown(data, now)
  return (
    <div className="champ-clock">
      <Icon name="clock" />
      {clock ? (
        <><span>{clock.label}</span>{clock.parts.map(([value, unit]) => <span className="champ-time" key={unit}><b>{value}</b>{unit}</span>)}</>
      ) : <span>{data.winner ? <>Winner: <b>{data.winner.name}</b></> : 'Contest ended'}</span>}
    </div>
  )
}

// A phone opens its own share sheet; elsewhere the ways to share open under the button.
function ShareLink({ link }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const text = `Join me on Play4Perks: ${link}`
  const share = async () => {
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'Play4Perks', text: 'Join me on Play4Perks', url: link })
        return
      } catch (problem) {
        // Closed by the player: nothing more to do.
        if (problem?.name === 'AbortError') return
      }
    }
    setOpen(!open)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      window.prompt('Copy this:', link)
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <>
      <button type="button" className="champ-share" aria-expanded={open} onClick={share}><Icon name="link" /> Share my referral link</button>
      {open && (
        <div className="champ-ways">
          <p>{link}</p>
          <div>
            <button type="button" onClick={copy}><Icon name="copy" /> {copied ? 'Copied' : 'Copy'}</button>
            <a href={`sms:?&body=${encodeURIComponent(text)}`}><Icon name="message" /> Text</a>
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><Icon name="send" /> WhatsApp</a>
          </div>
        </div>
      )}
    </>
  )
}

function OfficialRules({ rules }) {
  const { title, lead, sections } = officialRules(rules)
  return (
    <div className="champ-page champ-rules">
      <Link to="/customer/championship" className="champ-back"><Icon name="chevron-left" /> Championship</Link>
      <h1>Official Contest Rules</h1>
      <p className="champ-rules-name">{title}</p>
      <p className="champ-rules-lead">{lead}</p>
      <section className="champ-card">
        {sections.map((section, index) => (
          <div key={section.title}>
            <h2>{index + 1}. {section.title}</h2>
            {section.text.map((block, i) => (Array.isArray(block) ? <ul key={i}>{block.map((point) => <li key={point}>{point}</li>)}</ul> : <p key={i}>{block}</p>))}
          </div>
        ))}
      </section>
    </div>
  )
}

function Contest({ data }) {
  const { me, rules, top, state } = data
  const running = state !== 'over'
  const prize = prizeName(rules)
  return (
    <div className="champ-page">
      <header className="champ-hero">
        <Link to="/customer/promos" className="champ-back"><Icon name="chevron-left" /> Promos</Link>
        <div className="champ-words">
          <span className="champ-pill"><Icon name="crown" /> Play4Perks Exclusive</span>
          <h1>{contestDays(rules)}-Day Referral <em>Championship</em></h1>
          <p className={`champ-prize${prize.length > 12 ? ' is-long' : ''}`}>Win a FREE {prize}</p>
          <p className="champ-motto"><span>Invite. Compete. Win.</span></p>
        </div>
        <Prize rules={rules} picture={data.picture} className="champ-tv" />
        <p className="champ-lead">The member with the most qualified referrals wins a <b>FREE {isTv(rules) ? 'SMART TV' : prize}.</b></p>
        <Clock data={data} />
      </header>

      {me.out && <p className="champ-note" role="note">You are not in the ranking of this contest. Questions? <Link to="/customer/chat">Chat with us</Link></p>}
      {state === 'soon' && <p className="champ-note" role="note">The contest starts on {shortDay(rules.start)}. Friends who join before that day do not count.</p>}
      {data.winner && <p className="champ-note" role="status">🏆 {data.winner.name} won with {data.winner.qualified} qualified referrals.</p>}

      <div className="champ-two">
        <section className="champ-card">
          <h2><Icon name="users" /> Your Referral Progress</h2>
          <dl className="champ-numbers">
            <div><dt>Qualified Referrals</dt><dd>{me.qualified}</dd></div>
            <div><dt>Pending</dt><dd>{me.pending}</dd></div>
            <div className="is-gold"><dt>Current Rank</dt><dd>{me.rank ? `#${me.rank}` : '–'}</dd></div>
          </dl>
          {!me.out && (
            <div className="champ-need">
              <i aria-hidden="true"><b style={{ width: `${Math.min(100, (me.qualified / rules.minReferrals) * 100)}%` }} /></i>
              <small>{neededText(me.qualified, rules)}</small>
            </div>
          )}
        </section>
        <section className="champ-card">
          <h2><Icon name="trophy" /> Top Referrers</h2>
          {top.length ? (
            <ol className="champ-top">
              {top.map((player) => <li key={player.rank} className={player.you ? 'is-you' : undefined}><span>{player.rank}.</span><b>{player.you ? 'You' : player.name}</b><strong>{player.qualified}</strong></li>)}
            </ol>
          ) : <p className="champ-empty">{running ? 'Nobody has a qualified referral yet. Be the first!' : 'Nobody had a qualified referral.'}</p>}
        </section>
      </div>

      <section className="champ-card">
        <h2><Icon name="bolt" /> How It Works</h2>
        <ol className="champ-steps">
          <li><i><Icon name="upload" /></i>Share your referral link</li>
          <li><i><Icon name="users" /></i>Friends join and verify</li>
          <li><i><Icon name="crown" /></i>The most qualified referrals wins the {isTv(rules) ? 'TV' : prize}</li>
        </ol>
      </section>

      <section className="champ-card">
        <h2><Icon name="info" /> What counts as a qualified referral?</h2>
        <ul className="champ-counts">{qualifiedPoints(rules).map((point) => <li key={point}><i><Icon name="check" /></i>{point}</li>)}</ul>
      </section>

      {running && !me.out && <ShareLink link={referralLink(window.location.origin, data.roomCode, data.code)} />}
      <Link to="/customer/championship?view=rules" className="champ-official"><Icon name="audit" /> View official rules</Link>
      <footer className="champ-foot"><b><span>No purchase necessary</span></b><p>Purchases and deposits do not affect ranking. Official rules apply.</p></footer>
    </div>
  )
}

export function CustomerChampionshipPage() {
  const [data, setData] = useRemembered('championship-page')
  const [error, setError] = useState('')
  const [gone, setGone] = useState(false)
  const [fresh, setFresh] = useState(false)
  const refreshes = useRefreshes()
  const [params] = useSearchParams()
  const load = useCallback(async () => {
    try {
      const response = await fetch(config.REST_API.Championship.Me, { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
      const result = await response.json().catch(() => null)
      // Switched off: there is no page to show.
      if (response.status === 404 || result?.code === 'FEATURE_OFF') { setData(null); setGone(true); return }
      if (!response.ok) throw new Error(result?.message || 'Something went wrong. Please try again.')
      setData(result)
      setFresh(true)
      setError('')
    } catch (problem) {
      setError(problem.message)
    }
  }, [setData])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, RELOAD_MS)
    return () => clearInterval(timer)
  }, [load, refreshes])
  const rulesView = params.get('view') === 'rules'
  useEffect(() => { window.scrollTo(0, 0) }, [rulesView])

  // Not started yet: only its official rules can be read. What is remembered may be out of date, so ask first.
  const locked = data && !rulesView && isLocked(data)
  if (gone || (locked && fresh)) return <Navigate to="/customer" replace />
  return (
    <AppLayout route="customer">
      {data && !locked ? rulesView ? <OfficialRules rules={data.rules} /> : <Contest data={data} />
        : error ? <div className="status-banner error" role="alert">{error}</div> : <GlobalLoader message="Loading..." />}
    </AppLayout>
  )
}

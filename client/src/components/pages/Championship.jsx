import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import config from '../../config'
import { contestDays, countdown, neededText, officialRules, qualifiedPoints, shortDay } from '../../championship'
import { referralLink } from '../../referrals'
import { useRemembered } from '../../useRemembered'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { Icon } from '../ui/Icon'
import logo from '../../assets/championship-logo.png'
import './Championship.css'

const RELOAD_MS = 60000

// The TV is drawn, so it stays sharp on every screen.
function PrizeTv() {
  return (
    <svg className="champ-tv" viewBox="0 0 560 412" role="img" aria-label="A 55 inch Smart TV">
      <defs>
        <linearGradient id="champ-screen" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#160a4e" /><stop offset=".45" stopColor="#4a10a8" /><stop offset="1" stopColor="#1c0650" /></linearGradient>
        <linearGradient id="champ-wave" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#7a22e6" stopOpacity="0" /><stop offset=".6" stopColor="#a63dff" stopOpacity=".75" /><stop offset="1" stopColor="#e07bff" stopOpacity=".35" /></linearGradient>
        <linearGradient id="champ-side" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5b210c" /><stop offset=".25" stopColor="#2a0d33" /><stop offset="1" stopColor="#12051f" /></linearGradient>
        <linearGradient id="champ-rim" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#a65a12" /><stop offset=".3" stopColor="#ffd676" /><stop offset=".5" stopColor="#fff6cf" /><stop offset=".7" stopColor="#ffd676" /><stop offset="1" stopColor="#a65a12" /></linearGradient>
        <radialGradient id="champ-top"><stop stopColor="#ffca62" /><stop offset=".55" stopColor="#a2520f" /><stop offset="1" stopColor="#3a1230" /></radialGradient>
        <radialGradient id="champ-glow"><stop stopColor="#ff9d3c" stopOpacity=".95" /><stop offset=".45" stopColor="#d8389a" stopOpacity=".45" /><stop offset="1" stopColor="#7a22e6" stopOpacity="0" /></radialGradient>
        <radialGradient id="champ-dim"><stop stopColor="#0c0328" stopOpacity=".88" /><stop offset=".6" stopColor="#0c0328" stopOpacity=".6" /><stop offset="1" stopColor="#0c0328" stopOpacity="0" /></radialGradient>
        <clipPath id="champ-clip"><path d="M46 80 522 21v300L46 307z" /></clipPath>
      </defs>
      <ellipse cx="290" cy="190" rx="290" ry="200" fill="url(#champ-glow)" />
      <path d="M18 352v26c0 18 118 33 264 33s264-15 264-33v-26z" fill="url(#champ-side)" />
      <ellipse cx="282" cy="352" rx="264" ry="34" fill="url(#champ-top)" stroke="url(#champ-rim)" strokeWidth="5" />
      <path d="M20 380c10 17 122 29 262 29s252-12 262-29" fill="none" stroke="url(#champ-rim)" strokeWidth="2.5" opacity=".7" />
      <path d="m112 312-34 34M112 312l30 32M456 322l-32 32M456 322l36 30" stroke="#0b0713" strokeWidth="9" strokeLinecap="round" />
      <path d="M38 72 530 10v322L38 316z" fill="#0b0713" stroke="#6d5a86" strokeWidth="2" strokeLinejoin="round" />
      <g clipPath="url(#champ-clip)">
        <path d="M46 80 522 21v300L46 307z" fill="url(#champ-screen)" />
        <path d="M40 300C170 290 240 150 530 90v110C330 220 230 330 40 330z" fill="url(#champ-wave)" />
        <path d="M40 130C200 170 330 60 530 20v26C360 100 220 190 40 160z" fill="url(#champ-wave)" opacity=".5" />
        <ellipse cx="284" cy="184" rx="190" ry="135" fill="url(#champ-dim)" />
        <image href={logo} x="176" y="78" width="216" height="208" transform="rotate(-2.4 284 182)" />
        <path d="M46 80 330 45 180 312 46 307z" fill="#fff" opacity=".05" />
      </g>
      <path d="M38 72 530 10" stroke="#ffd08a" strokeWidth="2.5" />
    </svg>
  )
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function Clock({ data }) {
  const now = useNow()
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
  return (
    <div className="champ-page">
      <header className="champ-hero">
        <Link to="/customer/promos" className="champ-back"><Icon name="chevron-left" /> Promos</Link>
        <div className="champ-words">
          <span className="champ-pill"><Icon name="crown" /> Play4Perks Exclusive</span>
          <h1>{contestDays(rules)}-Day Referral <em>Championship</em></h1>
          <p className="champ-prize">Win a FREE 55” Smart TV</p>
          <p className="champ-motto"><span>Invite. Compete. Win.</span></p>
        </div>
        <PrizeTv />
        <p className="champ-lead">The member with the most qualified referrals wins a <b>FREE SMART TV.</b></p>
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
          <li><i><Icon name="crown" /></i>The most qualified referrals wins the TV</li>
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
  const [params] = useSearchParams()
  const load = useCallback(async () => {
    try {
      const response = await fetch(config.REST_API.Championship.Me, { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
      const result = await response.json().catch(() => null)
      // Switched off: there is no page to show.
      if (response.status === 404 || result?.code === 'FEATURE_OFF') { setData(null); setGone(true); return }
      if (!response.ok) throw new Error(result?.message || 'Something went wrong. Please try again.')
      setData(result)
      setError('')
    } catch (problem) {
      setError(problem.message)
    }
  }, [setData])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, RELOAD_MS)
    return () => clearInterval(timer)
  }, [load])
  const rulesView = params.get('view') === 'rules'
  useEffect(() => { window.scrollTo(0, 0) }, [rulesView])

  if (gone) return <Navigate to="/customer" replace />
  return (
    <AppLayout route="customer">
      {data ? rulesView ? <OfficialRules rules={data.rules} /> : <Contest data={data} />
        : error ? <div className="status-banner error" role="alert">{error}</div> : <GlobalLoader message="Loading..." />}
    </AppLayout>
  )
}

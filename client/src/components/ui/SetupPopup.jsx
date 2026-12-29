import { useEffect, useState, useSyncExternalStore } from 'react'
import dragon from '../../assets/dragon/peek.png'
import { installStore, startInstall } from '../../installApp'
import { useRefreshes } from '../../live'
import { turnOnPush } from '../../pushApp'
import { isDue, setupGate, setupPlan, shownMark } from '../../setupRules'
import { Icon } from './Icon'
import { Popup } from './Popup'
import { Help, usePush } from './PushApp'
import './SetupPopup.css'

const SHOWN_KEY = 'p4p_setup_shown'
const WAIT_MS = 4000
const PICTURE_MS = 2500

const token = () => window.localStorage.getItem('p4p_customer_token')
const due = () => { try { return isDue(window.sessionStorage.getItem(SHOWN_KEY), token()) } catch { return false } }

// The gold ring the box comes out of.
const SPARKS = [[100, 6, 3], [168, 36, 2], [194, 96, 3.4], [166, 168, 2.2], [98, 194, 2.8], [30, 162, 2], [7, 104, 3], [38, 30, 2.4]]
function Ring() {
  return (
    <svg className="setup-ring" viewBox="-12 -12 224 224" aria-hidden="true">
      <defs>
        <linearGradient id="setup-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fffbe0" /><stop offset=".4" stopColor="#ffd34f" /><stop offset="1" stopColor="#ff9d1c" /></linearGradient>
        <linearGradient id="setup-gold-fade" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe58a" /><stop offset="1" stopColor="#ff9d1c" stopOpacity="0" /></linearGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill="none" stroke="#ffae2b" strokeWidth="13" opacity=".16" />
      <circle cx="100" cy="100" r="92" fill="none" stroke="#ffc83d" strokeWidth="7" opacity=".28" />
      <circle cx="100" cy="100" r="92" fill="none" stroke="url(#setup-gold)" strokeWidth="3" />
      <circle cx="102" cy="99" r="95" fill="none" stroke="url(#setup-gold-fade)" strokeWidth="1.8" />
      <circle cx="97" cy="102" r="88" fill="none" stroke="url(#setup-gold-fade)" strokeWidth="1.4" />
      {SPARKS.map(([x, y, size]) => <circle key={x} cx={x} cy={y} r={size} fill="#fff6c8" />)}
    </svg>
  )
}

const PhonePicture = () => (
  <svg viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id="setup-phone" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0dcff" /><stop offset=".5" stopColor="#b98af0" /><stop offset="1" stopColor="#7a3fd0" /></linearGradient>
      <linearGradient id="setup-screen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5a1fa8" /><stop offset="1" stopColor="#22074a" /></linearGradient>
      <linearGradient id="setup-plus" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#dcc4ff" /></linearGradient>
    </defs>
    <rect x="13" y="3" width="34" height="58" rx="8" fill="url(#setup-phone)" />
    <rect x="16.5" y="6.5" width="27" height="51" rx="5" fill="url(#setup-screen)" />
    <rect x="25" y="9" width="10" height="2.6" rx="1.3" fill="#12032b" />
    {[[20, 17], [28, 17], [36, 17], [20, 25]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="5" height="5" rx="1.6" fill="#c9a2ff" opacity=".75" />)}
    <rect x="30" y="28" width="25" height="25" rx="7.5" fill="#3a0d78" opacity=".55" />
    <rect x="30" y="26.5" width="25" height="25" rx="7.5" fill="url(#setup-plus)" />
    <path d="M42.5 32.5v13M36 39h13" stroke="#7a1fe0" strokeWidth="3.6" strokeLinecap="round" />
  </svg>
)

const BellPicture = () => (
  <svg viewBox="0 0 64 64" aria-hidden="true">
    <defs><linearGradient id="setup-bell" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stopColor="#fff3a0" /><stop offset=".45" stopColor="#ffd01f" /><stop offset="1" stopColor="#f08a00" /></linearGradient></defs>
    <path d="M10 17c-4 5-5 12-3 18M16 20c-2.6 3.6-3.4 8-2.2 12M54 17c4 5 5 12 3 18M48 20c2.6 3.6 3.4 8 2.2 12" fill="none" stroke="#ffd23c" strokeWidth="2.8" strokeLinecap="round" />
    <g className="setup-bell">
      <circle cx="32" cy="9.5" r="4" fill="url(#setup-bell)" />
      <path d="M26.5 50a5.6 5.6 0 0 0 11 0Z" fill="#e88500" />
      <path d="M32 11c-9 0-14.500 6.600-14.500 15.500 0 10-2.200 13.500-5 16.700-1.700 2-.6 4.800 2 4.800h35c2.600 0 3.700-2.800 2-4.800-2.800-3.200-5-6.700-5-16.700C46.500 17.600 41 11 32 11Z" fill="url(#setup-bell)" />
      <path d="M24 20c1.600-3 4-4.300 6.600-4.600" fill="none" stroke="#fffbe0" strokeWidth="2.600" strokeLinecap="round" opacity=".9" />
    </g>
  </svg>
)

function Tile({ picture, label, state, busy, onClick }) {
  const done = state === 'done'
  return (
    <button type="button" className={`setup-tile${done ? ' is-done' : ''}`} disabled={done || busy} aria-label={done ? `${label}: done` : undefined} onClick={onClick}>
      {picture}
      <span>{label}</span>
      {done && <i className="setup-tick"><Icon name="check" /></i>}
    </button>
  )
}

function lead({ home, bell }, computer) {
  const add = computer ? 'Install this app' : 'Add this app to your Home Screen'
  if (home === 'todo' && bell !== 'done' && bell) return `${add} & turn on Notifications!`
  if (home === 'todo') return `${add} and open it with one tap!`
  if (bell === 'icon') return 'Last step: open Play4Perks from the lion on your Home Screen, and turn on Notifications there.'
  if (bell === 'todo' || bell === 'blocked') return 'Turn on Notifications and never miss a promo or reward!'
  return 'You will hear from us when there is something for you.'
}

function SetupBox({ plan, computer, busy, problem, onClose }) {
  const { home, bell } = plan
  const left = home === 'todo' || bell === 'todo'
  const allSet = !left && !['blocked', 'icon'].includes(bell)
  // On an iPhone notifications work only from the Home Screen, so there both tiles start with that.
  const next = home === 'todo' ? startInstall : turnOnPush
  return (
    <Popup className="setup" labelledBy="setup-title" describedBy="setup-lead" onClose={onClose}>
      <Ring />
      <span className="setup-dragon" aria-hidden="true"><img src={dragon} alt="" width="840" height="623" /></span>
      <div className="setup-body">
        <h2 id="setup-title">{allSet ? <>You’re <b>all set!</b></> : <>Get the best <b>experience!</b></>}</h2>
        <p id="setup-lead">{lead(plan, computer)}</p>
        <div className="setup-tiles">
          {home && <Tile picture={<PhonePicture />} label={computer ? 'Install the app' : 'Add to Home Screen'} state={home} onClick={startInstall} />}
          {bell && <Tile picture={<BellPicture />} label="Turn on Notifications" state={bell} busy={busy || ['blocked', 'icon'].includes(bell)} onClick={bell === 'later' ? startInstall : turnOnPush} />}
        </div>
        {bell === 'blocked' && home !== 'todo' && <div className="setup-help"><Help way="blocked" /></div>}
        {problem && <p className="setup-problem" role="alert">{problem}</p>}
      </div>
      <button type="button" className="setup-go" disabled={busy} onClick={left ? next : onClose}>
        {busy ? 'One moment' : left ? 'Set it up now' : allSet ? 'Let’s play' : 'Got it'} <Icon name="chevron" />
      </button>
    </Popup>
  )
}

// On the player's home page, by itself, until the app is on their Home Screen with notifications on.
export function SetupPopup() {
  const install = useSyncExternalStore(installStore.subscribe, installStore.get)
  const push = usePush()
  const plan = setupPlan(install, push)
  const [open, setOpen] = useState(false)
  const refreshes = useRefreshes()
  const wanted = plan.ready && plan.show

  useEffect(() => {
    if (open) return undefined
    if (!plan.ready) {
      // Too slow: the wheel need not wait any longer.
      const timer = setTimeout(() => setupGate.set(true), WAIT_MS)
      return () => clearTimeout(timer)
    }
    if (!wanted || !due()) { setupGate.set(true); return undefined }
    const show = () => {
      if (document.hidden || document.querySelector('dialog[open], [aria-modal="true"]')) return false
      try { window.sessionStorage.setItem(SHOWN_KEY, shownMark(token())) } catch { return true }
      setupGate.set(false)
      setOpen(true)
      return true
    }
    // With the dragon's picture ready, so it never climbs up late; a slow connection does not hold it back for long.
    let timer = 0
    let gone = false
    const picture = new Image()
    picture.src = dragon
    Promise.race([picture.decode().catch(() => {}), new Promise((resolve) => { setTimeout(resolve, PICTURE_MS) })]).then(() => {
      if (gone || show()) return
      timer = setInterval(() => { if (show()) clearInterval(timer) }, 1000)
    })
    return () => { gone = true; clearInterval(timer) }
  }, [open, plan.ready, wanted, refreshes])
  // Leaving the home page: the next visit decides again.
  useEffect(() => () => setupGate.set(false), [])

  return open && <SetupBox plan={plan} computer={install.computer} busy={push.busy} problem={push.problem} onClose={() => setOpen(false)} />
}

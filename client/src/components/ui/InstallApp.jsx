import { useState, useSyncExternalStore } from 'react'
import { closeInstallGuide, hideInstallLine, installStore, sayInstalled, startInstall } from '../../installApp'
import { Icon } from './Icon'
import { Popup } from './Popup'
import './InstallApp.css'

const APP_ICON = '/images/app-icon-192.png'
const useInstall = () => useSyncExternalStore(installStore.subscribe, installStore.get)
const titleFor = (computer) => (computer ? 'Install Play4Perks' : 'Add to Home Screen')

// The slim line at the top of the player's home page.
export function InstallLine() {
  const { way, hidden, computer } = useInstall()
  if (!way || hidden) return null
  return (
    <section className="install-line" aria-label={titleFor(computer)}>
      <img src={APP_ICON} alt="" />
      <span className="install-line-text">
        <b>{titleFor(computer)}</b>
        <small>Open Play4Perks like an app</small>
      </span>
      <button type="button" className="install-line-add" onClick={startInstall}>{computer ? 'Install' : 'Add'}</button>
      <button type="button" className="install-line-close" aria-label="Hide this line" onClick={hideInstallLine}><Icon name="x" /></button>
    </section>
  )
}

// The same thing in the player's menu, always there until the app is added.
export function InstallMenuItem({ onChoose }) {
  const { way, computer } = useInstall()
  if (!way) return null
  return (
    <button type="button" className="nav-item nav-install" onClick={() => { onChoose(); startInstall() }}>
      <span className="nav-icon has-picture"><img src={APP_ICON} alt="" /></span>
      <span className="nav-label">{titleFor(computer)}</span>
    </button>
  )
}

const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
const DRAWINGS = {
  share: <svg {...svg}><path d="M12 15V3M8 6.5 12 3l4 3.5M8 10H6v11h12V10h-2" /></svg>,
  add: <svg {...svg}><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8.5v7M8.5 12h7" /></svg>,
  done: <svg {...svg}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>,
  dots: <svg {...svg} strokeWidth="3.4"><path d="M12 5.5v0M12 12v0M12 18.5v0" /></svg>,
  dotsAcross: <svg {...svg} strokeWidth="3.4"><path d="M5.5 12v0M12 12v0M18.5 12v0" /></svg>,
  link: <svg {...svg}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>,
}

// Safari's menu button: small lines beside the address (three dots on some iPhones).
const LinesIcon = () => <svg {...svg} className="install-inline-icon"><path d="M4 7h16M4 12h16M4 17h10" /></svg>

// Checked on an iPhone 17 Pro Max: "Add to Home Screen" is only in Safari's own Share menu, under
// View More. A Share menu opened by our page (navigator.share) does not have it.
const LAST_STEPS = [
  { drawing: 'add', title: 'Tap “Add to Home Screen”', text: 'Can’t see it? Tap “View More” first.' },
  { drawing: 'done', title: 'Tap “Add”', text: 'The lion is now on your Home Screen.' },
]
const ANDROID_LAST_STEPS = [
  { drawing: 'add', title: 'Tap “Add to Home screen”', text: 'It may also say “Install app”.' },
  { drawing: 'done', title: 'Tap “Install” or “Add”', text: 'The lion is now on your Home screen.' },
]
// Each browser has these buttons in its own place.
const BROWSERS = { ios: 'Safari', 'ios-chrome': 'Chrome', 'android-chrome': 'Chrome' }
const GUIDES = {
  ios: [{ drawing: 'share', title: 'Tap Share', text: <>Can’t see it? Tap <LinesIcon /> or ••• next to the address first.</> }, ...LAST_STEPS],
  'ios-chrome': [{ drawing: 'share', title: 'Tap Share', text: 'Next to the address, on the right.' }, ...LAST_STEPS],
  'ios-other': [{ drawing: 'share', title: 'Tap Share', text: 'In your browser’s bar or in its menu.' }, ...LAST_STEPS],
  'android-chrome': [{ drawing: 'dots', title: 'Tap the three dots', text: 'Next to the address, on the right.' }, ...ANDROID_LAST_STEPS],
  android: [{ drawing: 'dots', title: 'Open the browser’s menu', text: 'The three dots or lines in its bar.' }, ...ANDROID_LAST_STEPS],
  inapp: [
    { drawing: 'dotsAcross', title: 'Tap the menu of this screen', text: 'The three dots in the corner.' },
    { drawing: 'link', title: 'Tap “Open in browser”', text: 'Or copy the link and open it in Safari or Chrome.' },
    { drawing: 'add', title: 'Tap “Add” there', text: 'Sign in and use this button again.' },
  ],
}

function CopyLink() {
  const [copied, setCopied] = useState(false)
  const address = window.location.origin
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true) } catch { setCopied(false) }
  }
  return (
    <div className="install-link">
      <span>{address.replace(/^https?:\/\//, '')}</span>
      <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
    </div>
  )
}

// The guide, for devices where the player has to do it by hand. Once per page, in AppLayout.
export function InstallGuide({ staff = false }) {
  const { guide } = useInstall()
  const steps = GUIDES[guide]
  if (!steps) return null
  const inApp = guide === 'inapp'
  return (
    <Popup className="install-guide" labelledBy="install-guide-title" onClose={closeInstallGuide}>
      <img className="install-guide-icon" src={APP_ICON} alt="" />
      <h2 id="install-guide-title">{inApp ? 'Open in your browser first' : 'Add to Home Screen'}</h2>
      <p>{inApp ? 'Play4Perks can’t be added from inside this app.' : `Three quick taps${BROWSERS[guide] ? ` in ${BROWSERS[guide]}` : ''}, and Play4Perks opens like an app.`}</p>
      <ol>
        {steps.map((step, index) => (
          <li key={step.title}>
            <span className="install-step-picture">{DRAWINGS[step.drawing]}</span>
            <span><b>{index + 1}. {step.title}</b><small>{step.text}</small></span>
          </li>
        ))}
      </ol>
      {!inApp && !guide.startsWith('android') && <p className="install-guide-note">You may need to sign in once more there.</p>}
      {inApp ? <CopyLink /> : <button type="button" className="install-guide-done" onClick={() => { if (!staff) sayInstalled(); closeInstallGuide() }}>I’ve added it</button>}
    </Popup>
  )
}

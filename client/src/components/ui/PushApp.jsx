import { useSyncExternalStore } from 'react'
import { choosePush, hidePushLine, pushStore, turnOffPush, turnOnPush } from '../../pushApp'
import { deviceOf, installStore, openInstallGuide, startInstall } from '../../installApp'
import { InstallLine } from './InstallApp'
import { Icon } from './Icon'
import './InstallApp.css'
import './PushApp.css'

export const usePush = () => useSyncExternalStore(pushStore.subscribe, pushStore.get)

// The one slim line at the top of the player's home page: notifications first, where one tap
// switches them on, else "Add to Home Screen" (which an iPhone needs before notifications).
export function HomeLine() {
  const { known, way, on, hidden, busy } = usePush()
  if (!known) return null
  if (way !== 'ask' || on || hidden) return <InstallLine />
  return (
    <section className="install-line" aria-label="Notifications">
      <span className="push-line-bell"><Icon name="bell" /></span>
      <span className="install-line-text">
        <b>Turn on notifications</b>
        <small>Promos, missions and your rewards</small>
      </span>
      <button type="button" className="install-line-add" disabled={busy} onClick={turnOnPush}>{busy ? 'One moment' : 'Turn on'}</button>
      <button type="button" className="install-line-close" aria-label="Hide this line" onClick={hidePushLine}><Icon name="x" /></button>
    </section>
  )
}

export function Switch({ label, note, checked, disabled, onChange }) {
  return (
    <label className="push-switch">
      <span><b>{label}</b><small>{note}</small></span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <i aria-hidden="true" />
    </label>
  )
}

function Steps({ steps }) {
  return <ol className="push-steps">{steps.map((step) => <li key={step}>{step}</li>)}</ol>
}

// Where a player who once tapped "Don't allow" can change it.
function allowSteps() {
  const device = deviceOf({ userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints })
  if (device === 'iphone' || device === 'ipad') return [`Open your ${device === 'ipad' ? 'iPad' : 'iPhone'}’s Settings.`, 'Tap Notifications, then Play4Perks.', 'Switch on Allow Notifications.']
  if (device === 'android') return ['Hold your finger on the Play4Perks icon and tap App info. In a browser, tap the icon left of the address.', 'Tap Notifications.', 'Switch them on, then open this page again.']
  return ['Click the icon left of the address.', 'Set Notifications to Allow.', 'Load this page again.']
}

// staff: a supervisor's own Home Screen icon.
export function Help({ way, staff = false }) {
  if (way === 'blocked') return <><p className="push-note">Notifications are blocked for Play4Perks on this device. To allow them:</p><Steps steps={allowSteps()} /></>
  if (way === 'update') return <p className="push-note">Your iPhone needs iOS 16.4 or newer for notifications. Update it in Settings, General, Software Update.</p>
  if (way === 'inapp') return <p className="push-note">Open Play4Perks in Safari or Chrome to turn on notifications. They don’t work inside this app.</p>
  // iPhone and iPad in a browser. Without a guide to offer, the icon is on the Home Screen already.
  const canAdd = staff || Boolean(installStore.get().way)
  return (
    <>
      <p className="push-note">Apple allows notifications only from your Home Screen:</p>
      <Steps steps={[canAdd ? 'Add Play4Perks to your Home Screen.' : 'Go to your Home Screen.', 'Open it from the lion icon and sign in.', staff ? 'Open Settings and switch on Notifications.' : 'Tap Turn on at the top of Home, then Allow.']} />
      {canAdd && <button type="button" className="edit-btn" onClick={staff ? openInstallGuide : startInstall}>Show me how to add it</button>}
    </>
  )
}

// In the player's Settings.
export function PushSettings() {
  const { known, way, on, promos, busy, problem } = usePush()
  if (!known || !way) return null
  return (
    <section className="account-settings-card push-settings">
      <div className="account-settings-card-title">
        <h2><span className="line-picture" aria-hidden="true"><Icon name="bell" /></span>Notifications</h2>
        <p>Get news on this device, even when Play4Perks is closed.</p>
      </div>
      {way === 'ask' ? (
        <>
          <Switch label="Notifications" note="Your claims, points, game accounts and messages from our team" checked={on} disabled={busy} onChange={(next) => (next ? turnOnPush() : turnOffPush())} />
          {on && <Switch label="Promos and daily missions" note="When a promo starts, and a reminder for your missions" checked={promos} disabled={busy} onChange={(next) => choosePush({ promos: next })} />}
        </>
      ) : <Help way={way} />}
      {problem && <p className="push-problem" role="alert">{problem}</p>}
    </section>
  )
}

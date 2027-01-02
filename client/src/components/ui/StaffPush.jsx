import { choosePush, hidePushLine, turnOffPush, turnOnPush } from '../../pushApp'
import { openInstallGuide } from '../../installApp'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { mayUse, useStaffAccess } from '../../staffAccess'
import { Icon } from './Icon'
import { Help, Switch, usePush } from './PushApp'
import './InstallApp.css'
import './PushApp.css'

// The same names as in server/staffPush.js.
const KINDS = [
  { kind: 'players', label: 'New players', note: 'Someone signed up and waits for approval', path: '/supervisor/approvals' },
  { kind: 'claims', label: 'Claims', note: 'A player asked for game credit', path: '/supervisor/game-credit' },
  { kind: 'accounts', label: 'Game accounts', note: 'A player asked for a game account', path: '/supervisor/game-accounts' },
  { kind: 'chat', label: 'Chat messages', note: 'A player wrote and nobody has read it yet', path: '/supervisor/chat' },
  { kind: 'help', label: 'Calls for a manager', note: 'A VA needs your help in a chat', path: '/supervisor/chat' },
  { kind: 'explain', label: 'Explanations', note: 'The grandmaster asks why a case took long', path: '/supervisor/incident-reports' },
  { kind: 'incidents', label: 'Incident reports', note: 'A manager wrote what happened in a chat', path: '/supervisor/incident-reports', masterOnly: true },
  { kind: 'birthday', label: 'Birthday Freeplay', note: 'A birthday today, or an ID to check', path: '/supervisor/birthday-freeplay' },
  { kind: 'referrals', label: 'Referral bonuses', note: 'A bonus is ready for your approval', path: '/supervisor/referrals' },
  { kind: 'phones', label: 'New phone numbers', note: 'A player asked to change their phone number', path: '/supervisor/approvals' },
  { kind: 'gamerooms', label: 'Gameroom requests', note: 'A gameroom wants to join Play4Perks', path: '/supervisor/features', ownerOnly: true },
  { kind: 'features', label: 'Feature requests', note: 'A game room asks for something new', path: '/supervisor/feature-requests', ownerOnly: true },
]
const NIGHT = { from: 22, to: 7 }
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ hour, label: `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}` }))

// The slim line at the top of the supervisor's or basic user's home page, and of the basic user's chat.
export function StaffPushLine({ role = 'supervisor' }) {
  const { known, way, on, hidden, busy } = usePush()
  // Basic users only hear of chat messages.
  const chat = mayUse(useStaffAccess(), 'chat')
  if (!chat || !known || on || hidden || !['ask', 'install'].includes(way)) return null
  const ask = way === 'ask'
  return (
    <section className="install-line staff-push-line" aria-label="Notifications">
      <span className="push-line-bell"><Icon name="bell" /></span>
      <span className="install-line-text">
        <b>{ask ? 'Turn on notifications' : 'Get notifications'}</b>
        <small>{ask ? role === 'basic' ? 'New chat messages' : 'Players, claims and chats' : 'Add Play4Perks to your Home Screen first'}</small>
      </span>
      <button type="button" className="install-line-add" disabled={busy} onClick={ask ? turnOnPush : openInstallGuide}>{busy ? 'One moment' : ask ? 'Turn on' : 'Add'}</button>
      <button type="button" className="install-line-close" aria-label="Hide this line" onClick={hidePushLine}><Icon name="x" /></button>
    </section>
  )
}

function HourChoice({ label, value, other, disabled, onChange }) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}>
        {HOURS.filter(({ hour }) => hour !== other).map(({ hour, label: name }) => <option key={hour} value={hour}>{name}</option>)}
      </select>
    </label>
  )
}

// In their Settings: on or off here, which kinds (supervisors), and when to be left alone.
export function StaffPushSettings({ role = 'supervisor' }) {
  const { known, way, on, off, quiet, busy, problem } = usePush()
  const { features, platformOwner } = useRoomFeatures(role)
  const chat = mayUse(useStaffAccess(), 'chat')
  const isMaster = useIsMasterSupervisor(role === 'supervisor')
  if (!chat || !known || !way) return null
  return (
    <section className="account-settings-card push-settings">
      <div className="account-settings-card-title">
        <h2><span className="line-picture" aria-hidden="true"><Icon name="bell" /></span>Notifications</h2>
        <p>Know at once when {role === 'basic' ? 'a player writes in the chat' : 'something needs you'}, even when Play4Perks is closed. Only for this device.</p>
      </div>
      {way === 'ask' ? (
        <>
          <Switch label="Notifications" note={role === 'basic' ? 'New chat messages that nobody has read yet' : platformOwner ? 'From every game room' : 'From your game room'} checked={on} disabled={busy} onChange={(next) => (next ? turnOnPush() : turnOffPush())} />
          {on && (
            <>
              {role !== 'basic' && <div className="staff-push-kinds">
                {KINDS.filter(({ path, ownerOnly, masterOnly }) => (!ownerOnly || platformOwner) && (!masterOnly || isMaster) && isPathOn(features, path)).map(({ kind, label, note }) => (
                  <Switch key={kind} label={label} note={note} checked={!off.includes(kind)} disabled={busy} onChange={(next) => choosePush({ off: next ? off.filter((item) => item !== kind) : [...off, kind] })} />
                ))}
              </div>}
              <Switch label="Quiet hours" note="Nothing arrives then. You get it afterwards, if it still needs you" checked={Boolean(quiet)} disabled={busy} onChange={(next) => choosePush({ quiet: next ? NIGHT : null })} />
              {quiet && (
                <div className="staff-push-hours">
                  <HourChoice label="From" value={quiet.from} other={quiet.to} disabled={busy} onChange={(from) => choosePush({ quiet: { ...quiet, from } })} />
                  <HourChoice label="To" value={quiet.to} other={quiet.from} disabled={busy} onChange={(to) => choosePush({ quiet: { ...quiet, to } })} />
                  <small>Your own local time</small>
                </div>
              )}
            </>
          )}
        </>
      ) : <Help way={way} staff />}
      {problem && <p className="push-problem" role="alert">{problem}</p>}
    </section>
  )
}

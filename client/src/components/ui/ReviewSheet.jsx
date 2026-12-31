import { initials } from '../../initials'
import { Icon } from './Icon'
import './ReviewSheet.css'

// A player's details for supervisors and staff, in Damian's design (2026-12-29): a card with the
// player and their status, a box for every detail, a note, and big buttons.
const STATUS = {
  pending_review: { text: 'Pending review', icon: 'clock' },
  approved: { text: 'Approved', icon: 'check' },
  rejected: { text: 'Rejected', icon: 'x' },
  disabled: { text: 'Disabled', icon: 'lock' },
}

// On phones and tablets the details are a screen of their own: a way back, the title, and at the
// right what `action` holds.
export function ReviewTop({ title, onBack, action }) {
  return (
    <div className="rv-top">
      <button type="button" className="rv-square" aria-label="Back to the list" onClick={onBack}><Icon name="chevron-left" /></button>
      <h2>{title}</h2>
      {action || <span className="rv-square is-empty" aria-hidden="true" />}
    </div>
  )
}

export function ReviewPlayer({ name, phone, status }) {
  const state = STATUS[status]
  return (
    <div className="rv-glow rv-player">
      <span className="rv-avatar" aria-hidden="true">{initials(name, '--')}</span>
      <span className="rv-who"><b>{name || '-'}</b><span>{phone}</span></span>
      {state && <span className={`rv-status is-${status}`}><Icon name={state.icon} /> {state.text}</span>}
    </div>
  )
}

// One detail. With `input` it can be typed in, else `value` is shown.
export function ReviewField({ icon, label, value, input, error, wide }) {
  const Box = input ? 'label' : 'div'
  return (
    <Box className={`rv-field${wide ? ' is-wide' : ''}${error ? ' has-error' : ''}`}>
      <Icon name={icon} />
      <span className="rv-label">{label}</span>
      {input ? <input autoCapitalize="off" autoComplete="off" aria-invalid={error ? true : undefined} {...input} /> : <span className="rv-value">{value || '-'}</span>}
      {error && <span className="rv-error">{error}</span>}
    </Box>
  )
}

export function ReviewNote({ children }) {
  return <p className="rv-glow rv-note"><Icon name="info" /> <span>{children}</span></p>
}

export function ReviewButton({ tone, icon, children, ...rest }) {
  return <button type="button" className={`rv-button is-${tone}`} {...rest}><Icon name={icon} /> {children}</button>
}

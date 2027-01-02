import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import config from '../../config'
import dragon from '../../assets/dragon/request.png'
import { trackEvent } from '../../analytics'
import { POPULAR_GAMES } from '../../data/popularGames'
import { AppLayout } from '../layout/AppLayout'
import { AwayNote, backAt, useAway } from '../ui/AwayNote'
import { Icon } from '../ui/Icon'
import { requestJson } from './GameCredit'
import './RequestAccount.css'

const API = config.REST_API.GameAccounts
const TYPES = [
  { value: 'new', title: 'New Account', note: 'Create for me', plus: true },
  { value: 'existing', title: 'Existing Account', note: 'Add / Recover' },
]

function Choice({ checked, className, name, value, onPick, children }) {
  return (
    <label className={`ra-choice ${className}${checked ? ' is-on' : ''}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onPick(value)} />
      {checked && <span className="ra-tick"><Icon name="check" /></span>}
      {children}
    </label>
  )
}

function Step({ number, title, note, children }) {
  return (
    <fieldset className="ra-step">
      <legend className="sr-only">{title}</legend>
      <div className="ra-step-title" aria-hidden="true"><b>{number}</b><span>{title}{note ? <em>{note}</em> : <i>*</i>}</span></div>
      {children}
    </fieldset>
  )
}

function Field({ icon, label, ...input }) {
  return (
    <label className="ra-field">
      <Icon name={icon} />
      <span className="sr-only">{label}</span>
      <input {...input} placeholder={`${label} *`} required />
    </label>
  )
}

function RequestAccount() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ game: '', accountType: 'new', fullName: '', email: '', phone: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [sent, setSent] = useState(null)
  const [hours, setHours] = useState(null)
  const away = useAway(hours)

  // The form is there at once; what we know about the player fills the boxes still empty.
  useEffect(() => {
    requestJson(API.Me, 'customer').then(({ contact, hours: night }) => {
      setHours(night)
      setForm((now) => ({ ...now, fullName: now.fullName || contact.fullName, email: now.email || contact.email, phone: now.phone || contact.phone }))
    }).catch((problem) => setLoadError(problem.message))
  }, [])

  const set = (key) => (value) => { setError(''); setForm((now) => ({ ...now, [key]: value })) }
  const typed = (key) => ({ value: form[key], onChange: (event) => set(key)(event.target.value) })

  const submit = async (event) => {
    event.preventDefault()
    if (busy || away) return
    if (!form.game) { setError('Choose a game first.'); return }
    setBusy(true)
    setError('')
    try {
      const { request } = await requestJson(API.Request, 'customer', { method: 'POST', body: JSON.stringify(form) })
      setSent(request)
      setForm((now) => ({ ...now, game: '' }))
      trackEvent('request_game_account')
      window.scrollTo({ top: 0 })
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ra-page">
      <header className="ra-hero">
        <button type="button" className="ra-nav" aria-label="Back" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/customer'))}><Icon name="chevron-left" /></button>
        <img src={dragon} alt="" width="640" height="440" className="ra-dragon" />
        <button type="button" className="ra-nav is-close" aria-label="Close" onClick={() => navigate('/customer')}><Icon name="x" /></button>
        <h1><span>Request a</span> <strong>Game Account</strong></h1>
        <p>Get set up with your favorite game!</p>
      </header>

      {away && !sent && <AwayNote hours={hours} />}

      {loadError && <div className="status-banner error" role="alert">{loadError}</div>}

      {sent ? (
        <section className="ra-card ra-sent" role="status">
          <span className="ra-sent-mark"><Icon name="check" /></span>
          <h2>Request sent!</h2>
          <p>Our team will review your <b>{sent.game}</b> request (#{sent.code}) and contact you soon. Your Mobile ID and password will show on your home page.</p>
          <button type="button" className="ra-submit" onClick={() => navigate('/customer')}>Done</button>
          <button type="button" className="ra-again" onClick={() => setSent(null)}>Ask for another account</button>
        </section>
      ) : (
        <>
          <ul className="ra-points">
            <li><Icon name="bolt" /> Quick Request</li>
            <li><Icon name="shield" /> Verified Setup</li>
            <li><Icon name="headset" /> Team Support</li>
          </ul>
          <form className="ra-card" onSubmit={submit}>
            <Step number="1" title="Select game / platform">
              <div className="ra-games">
                {POPULAR_GAMES.map(({ id, name, image }) => (
                  <Choice key={id} name="game" value={name} className="ra-game" checked={form.game === name} onPick={set('game')}>
                    <span className="ra-mark"><img src={image} alt="" /></span><span>{name}</span>
                  </Choice>
                ))}
              </div>
            </Step>
            <Step number="2" title="Account type">
              <div className="ra-types">
                {TYPES.map((type) => (
                  <Choice key={type.value} name="type" value={type.value} className="ra-type" checked={form.accountType === type.value} onPick={set('accountType')}>
                    <span className="ra-person"><Icon name="user" />{type.plus && <b>+</b>}</span>
                    <span><b>{type.title}</b><small>{type.note}</small></span>
                  </Choice>
                ))}
              </div>
            </Step>
            <Step number="3" title="Your information" note="(all required)">
              <Field icon="user" label="Full Name" maxLength={100} autoComplete="name" {...typed('fullName')} />
              <Field icon="mail" label="Email Address" type="email" maxLength={254} autoComplete="email" {...typed('email')} />
              <Field icon="phone" label="Phone Number (WhatsApp OK)" type="tel" maxLength={30} autoComplete="tel" {...typed('phone')} />
            </Step>
            {error && <p className="ra-error" role="alert">{error}</p>}
            <button type="submit" className="ra-submit" disabled={busy || away}>{!away && <Icon name="send" />} {away ? `Opens ${backAt(hours)}` : busy ? 'Sending…' : 'Submit request'}</button>
            <p className="ra-note"><Icon name="pending" /> Our team will review your request and contact you soon with your account details.</p>
          </form>
        </>
      )}

    </div>
  )
}

export function RequestAccountPage() {
  return <AppLayout route="customer"><RequestAccount /></AppLayout>
}

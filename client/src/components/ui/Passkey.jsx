import { useEffect, useRef, useState } from 'react'
import { askLater, canUsePasskeys, listPasskeys, passkeyHere, passkeyProblem, prepareQuestion, quietProblem, removePasskey, signInWithPasskey, turnOnPasskey } from '../../passkey'
import { AuthPage } from '../layout/AuthPage'
import { Icon } from './Icon'
import './Passkey.css'

export function FaceFinger() {
  return <span className="passkey-icons" aria-hidden="true"><Icon name="face" /><Icon name="fingerprint" /></span>
}

function useSupport() {
  const [supported, setSupported] = useState(false)
  useEffect(() => { let here = true; canUsePasskeys().then((yes) => { if (here) setSupported(yes) }); return () => { here = false } }, [])
  return supported
}

// On the sign-in page, below "Log In". Only on devices that can do it. `auto`: open it now, without a tap.
export function PasskeySignIn({ auto, onAuto, disabled, onSignedIn, onProblem }) {
  const supported = useSupport()
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (supported) prepareQuestion('sign-in').catch(() => { /* asked again at the tap */ }) }, [supported])
  const asking = useRef(null)
  const signIn = async (byItself) => {
    const { signal } = asking.current = new AbortController()
    setBusy(true)
    onProblem('')
    try {
      const data = await signInWithPasskey({ byItself, signal })
      if (!signal.aborted) onSignedIn(data)
    } catch (error) {
      if (signal.aborted) return
      if (!byItself || !quietProblem(error)) onProblem(passkeyProblem(error, 'sign-in'))
      prepareQuestion('sign-in').catch(() => {})
      setBusy(false)
    }
  }
  const start = useRef(null)
  useEffect(() => { start.current = () => { onAuto(); signIn(true) } })
  useEffect(() => {
    if (!supported || !auto) return undefined
    // Browsers refuse it on a page that is not in front.
    let timer
    const open = () => { if (document.visibilityState === 'visible') timer = window.setTimeout(() => start.current()) }
    open()
    document.addEventListener('visibilitychange', open)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', open) }
  }, [supported, auto])
  // Leaving the page (another way in, or Forgot password) closes the question.
  useEffect(() => () => asking.current?.abort(), [])
  if (!supported) return null
  return (
    <>
      <span className="passkey-or" aria-hidden="true">or</span>
      <button type="button" className="auth-second passkey-sign-in" disabled={disabled || busy} onClick={() => signIn(false)}><FaceFinger /><span>{busy ? 'One moment…' : 'Sign in with face or fingerprint'}</span></button>
    </>
  )
}

// Shown once after a password sign-in.
export function PasskeyOffer({ onDone }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  useEffect(() => { prepareQuestion('add').catch(() => {}) }, [])
  const turnOn = async () => {
    setBusy(true)
    setStatus({ type: 'idle', message: '' })
    try {
      await turnOnPasskey()
      onDone()
    } catch (error) {
      setStatus({ type: 'error', message: passkeyProblem(error, 'add') })
      prepareQuestion('add').catch(() => {})
      setBusy(false)
    }
  }
  return (
    <AuthPage title="Sign in" accent="faster" intro="Next time, use your face or fingerprint instead of your password." status={status}>
      <div className="passkey-offer">
        <FaceFinger />
        <ul>
          <li><Icon name="check" />One tap, nothing to type</li>
          <li><Icon name="check" />Your face and fingerprint never leave this device</li>
          <li><Icon name="check" />Your password still works</li>
        </ul>
        <button type="button" className="auth-button" disabled={busy} onClick={turnOn}><span>{busy ? 'One moment…' : 'Turn it on'}</span><Icon name="arrowRight" /></button>
        <button type="button" className="auth-link" disabled={busy} onClick={() => { askLater(); onDone() }}>Not now</button>
        <p>Only turn this on if this is your own device.</p>
      </div>
    </AuthPage>
  )
}

const day = (value) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

// In Settings.
export function PasskeySettings() {
  const supported = useSupport()
  const [passkeys, setPasskeys] = useState(null)
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  useEffect(() => { listPasskeys().then((data) => setPasskeys(data.passkeys)).catch(() => { /* the rest of Settings works */ }) }, [])
  const here = passkeyHere()
  const isHere = Boolean(passkeys?.length && here && (!here.row || passkeys.some(({ id }) => id === here.row)))
  const offer = supported && passkeys && !isHere
  useEffect(() => { if (offer) prepareQuestion('add').catch(() => {}) }, [offer])
  if (!passkeys || (!supported && !passkeys.length)) return null

  const act = async (name, work, done) => {
    setBusy(name)
    setStatus({ type: '', message: '' })
    try {
      setPasskeys(await work())
      setStatus({ type: 'success', message: done })
    } catch (error) {
      setStatus({ type: 'error', message: passkeyProblem(error, 'add') })
      if (name === 'add') prepareQuestion('add').catch(() => {})
    } finally {
      setBusy('')
    }
  }
  return (
    <section className="account-settings-card passkey-settings">
      <div className="account-settings-card-title">
        <h2><span className="line-picture" aria-hidden="true"><Icon name="face" /></span>Face or fingerprint sign-in</h2>
        <p>Sign in with one tap. Your face and fingerprint never leave your device.</p>
      </div>
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
      {passkeys.length > 0 && (
        <ul className="passkey-list">
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              <span><b>{passkey.device}{here?.row === passkey.id ? ' (this device)' : ''}</b><small>{passkey.lastUsedAt ? `Last used ${day(passkey.lastUsedAt)}` : `Turned on ${day(passkey.createdAt)}`}</small></span>
              <button type="button" disabled={Boolean(busy)} aria-label={`Remove ${passkey.device}`} onClick={() => act(`remove-${passkey.id}`, () => removePasskey(passkey.id), 'Removed. That device needs your password again.')}>{busy === `remove-${passkey.id}` ? 'Removing…' : 'Remove'}</button>
            </li>
          ))}
        </ul>
      )}
      {offer && <button type="button" className="edit-btn" disabled={Boolean(busy)} onClick={() => act('add', turnOnPasskey, 'It is on. It opens by itself the next time you log in.')}>{busy === 'add' ? 'One moment…' : 'Turn on for this device'}</button>}
    </section>
  )
}

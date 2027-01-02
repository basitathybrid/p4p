import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'
import { askForGameRoom } from '../../roomChoice'
import { AuthField, AuthPage, PasswordEye } from '../layout/AuthPage'
import { openSignup } from '../../openSignup'
import { trackEvent } from '../../analytics'
import { forgetSignedOut, opensByItself, shouldOfferPasskey, signedInWithPassword } from '../../passkey'
import { signedInHere } from '../../installApp'
import { PasskeyOffer, PasskeySignIn } from '../ui/Passkey'
import { ForgotPassword } from './ForgotPassword'

const sanitizePhoneInput = (value) => {
  const normalized = String(value || '').trim()
  const digits = normalized.replace(/\D/g, '')

  if (!digits) return ''

  return normalized.startsWith('+') ? `+${digits}` : digits
}

export function CustomerLoginPage() {
  const navigate = useNavigate()
  // From the home page's Chat button or a chat notification: straight to the chat once a game room is
  // chosen. The notification may say so while Face ID is already open.
  const from = useLocation().state
  const toChat = Boolean(from?.chat)
  // From the sign-up form of another game room, which this number's account can add: { name, roomCode }.
  const addRoom = from?.addRoom
  const chat = useRef(toChat)
  useEffect(() => { chat.current = toChat }, [toChat])
  const [form, setForm] = useState({ identifier: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState({})
  const [showPasswordReset, setShowPasswordReset] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // Shown once to a player whose game room was frozen while they were signed in.
  const [status, setStatus] = useState(() => {
    const notice = window.sessionStorage.getItem('p4p_login_notice')
    if (notice) return { type: 'error', message: notice }
    // They left the sign-up page to read the text.
    if (addRoom) return { type: 'success', message: `Log in, then add ${addRoom.name} to your account.` }
    return openSignup() ? { type: 'success', message: 'Your sign-up is waiting for the code from the text message.', signupLink: 'Enter the code' } : { type: 'idle', message: '' }
  })
  // Face or fingerprint opens by itself, once per visit to this page.
  const [autoFace, setAutoFace] = useState(() => opensByItself(status.message))
  useEffect(() => { window.sessionStorage.removeItem('p4p_login_notice'); forgetSignedOut() }, [])
  const [loading, setLoading] = useState(false)
  // Where to go after "Sign in faster next time", which is offered after a password sign-in.
  const [offerThen, setOfferThen] = useState(null)

  // Keeps the sign-in and returns the page to open.
  const signedIn = (data, method) => {
    localStorage.setItem('p4p_user_role', data.role)
    localStorage.setItem('p4p_customer_token', data.token)
    localStorage.setItem('p4p_customer_phone', data.phone)
    signedInHere()
    if (method !== 'passkey') signedInWithPassword()
    const forChat = chat.current
    trackEvent('login', { method })
    // Every sign-in asks which game room to open (unless no room has the player as a member).
    const chooseRoom = data.role === 'customer' && Boolean(data.needsRoomChoice)
    askForGameRoom(chooseRoom, undefined, forChat)
    if (addRoom && data.role === 'customer') return `/customer/join-room?room=${encodeURIComponent(addRoom.roomCode)}`
    return chooseRoom ? '/customer/choose-room' : forChat ? '/customer/chat' : '/customer'
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValue = name === 'identifier' ? sanitizePhoneInput(value) : value
    setForm((current) => ({ ...current, [name]: nextValue }))
    setFieldErrors((current) => {
      if (!current[name]) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setStatus({ type: 'idle', message: '' })

    const errors = {}
    if (!form.identifier.trim()) errors.identifier = 'This field is required.'
    if (!form.password.trim()) errors.password = 'This field is required.'

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setLoading(true)

    const payload = {
      identifier: form.identifier,
      password: form.password,
    }

    try {
      const response = await fetch(config.REST_API.Auth.Login, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await response.json()

      if (!response.ok) {
        if (data.code === 'SIGNUP_LOCKED') {
          navigate('/signup', { state: { locked: true, retryAfterSeconds: data.retryAfterSeconds } })
          return
        }

        setStatus({ type: 'error', message: data.message || 'Login failed.', signupLink: data.code === 'SIGNUP_UNFINISHED' && 'Sign up again' })
        return
      }

      const page = signedIn(data, 'phone')
      if (data.role === 'customer' && await shouldOfferPasskey().catch(() => false)) setOfferThen(page)
      else navigate(page)
    } catch (error) {
      setStatus({ type: 'error', message: 'Something went wrong while logging in.' })
    } finally {
      setLoading(false)
    }
  }

  if (offerThen) return <PasskeyOffer onDone={() => navigate(offerThen)} />

  if (showPasswordReset) {
    return (
      <ForgotPassword
        startPhone={form.identifier}
        onBack={() => setShowPasswordReset(false)}
        onDone={(phone, message) => {
          setForm({ identifier: phone, password: '' })
          setStatus({ type: 'success', message })
          setShowPasswordReset(false)
        }}
      />
    )
  }

  return (
    <AuthPage title="Customer" accent="Login" intro="Welcome back! Log in to access your account and keep earning rewards." status={status}>
      <form onSubmit={handleSubmit} className="auth-form" noValidate>
        <div className="auth-fields is-one">
          <AuthField label="Phone Number" icon={<UsFlag />} error={fieldErrors.identifier}>
            <input name="identifier" inputMode="tel" autoComplete="username" value={form.identifier} onChange={handleChange} placeholder="5551234567" aria-invalid={Boolean(fieldErrors.identifier)} />
          </AuthField>
          <AuthField label="Password" icon="lock" error={fieldErrors.password}>
            <input type={showPassword ? 'text' : 'password'} name="password" autoComplete="current-password" value={form.password} onChange={handleChange} placeholder="Your password" aria-invalid={Boolean(fieldErrors.password)} />
            <PasswordEye shown={showPassword} onToggle={() => setShowPassword((visible) => !visible)} />
          </AuthField>
        </div>
        <button type="submit" className="auth-button" disabled={loading}><span>{loading ? 'Logging in...' : 'Log In'}</span><Icon name="arrowRight" /></button>
        <PasskeySignIn auto={autoFace} onAuto={() => setAutoFace(false)} disabled={loading} onSignedIn={(data) => navigate(signedIn(data, 'passkey'))} onProblem={(message) => setStatus({ type: message ? 'error' : 'idle', message })} />
        <button type="button" className="auth-link" onClick={() => { setShowPasswordReset(true); setFieldErrors({}); setStatus({ type: 'idle', message: '' }) }}>Forgot password?</button>
      </form>
      <p className="auth-switch">New here? <Link to="/signup">Create an account</Link></p>
    </AuthPage>
  )
}

export default CustomerLoginPage

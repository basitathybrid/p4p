import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import config from '../../config'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'
import { askForGameRoom } from '../../roomChoice'
import { AuthField, AuthPage, PasswordEye } from '../layout/AuthPage'
import { trackEvent } from '../../analytics'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sanitizePhoneInput = (value) => {
  const normalized = String(value || '').trim()
  const digits = normalized.replace(/\D/g, '')

  if (!digits) return ''

  return normalized.startsWith('+') ? `+${digits}` : digits
}

export function CustomerLoginPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ identifier: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState({})
  const [resetEmail, setResetEmail] = useState('')
  const [resetError, setResetError] = useState('')
  const [showPasswordReset, setShowPasswordReset] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [loading, setLoading] = useState(false)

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

        setStatus({ type: 'error', message: data.message || 'Login failed.' })
        return
      }

      localStorage.setItem('p4p_user_role', data.role)
      localStorage.setItem('p4p_customer_token', data.token)
      localStorage.setItem('p4p_customer_phone', data.phone)
      trackEvent('login', { method: 'phone' })
      // Every sign-in asks which game room to open (unless no room has the player as a member).
      const chooseRoom = data.role === 'customer' && Boolean(data.needsRoomChoice)
      askForGameRoom(chooseRoom)
      navigate(chooseRoom ? '/customer/choose-room' : '/customer')
    } catch (error) {
      setStatus({ type: 'error', message: 'Something went wrong while logging in.' })
    } finally {
      setLoading(false)
    }
  }

  const handlePasswordReset = async (event) => {
    event.preventDefault()
    setStatus({ type: 'idle', message: '' })

    if (!resetEmail.trim()) {
      setResetError('This field is required.')
      return
    }

    if (!EMAIL_PATTERN.test(resetEmail.trim())) {
      setResetError('Enter a valid email address.')
      return
    }

    setResetError('')
    setLoading(true)

    try {
      const response = await fetch(config.REST_API.Auth.ForgotPassword, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      })
      const data = await response.json()

      if (!response.ok) {
        setStatus({ type: 'error', message: data.message || 'Unable to reset your password.' })
        return
      }

      setStatus({ type: 'success', message: data.message })
    } catch (error) {
      setStatus({ type: 'error', message: 'Unable to reset your password right now.' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthPage title="Customer" accent="Login" intro="Welcome back! Log in to access your account and keep earning rewards." status={status}>
      {showPasswordReset ? (
        <form onSubmit={handlePasswordReset} className="auth-form" noValidate>
          <div className="auth-fields is-one">
            <AuthField label="Account Email Address" icon="mail" error={resetError}>
              <input type="email" name="resetEmail" autoComplete="email" value={resetEmail} onChange={(event) => { setResetEmail(event.target.value); if (resetError) setResetError('') }} placeholder="name@example.com" aria-invalid={Boolean(resetError)} />
            </AuthField>
          </div>
          <button type="submit" className="auth-button" disabled={loading}>{loading ? 'Sending...' : 'Email Temporary Password'}</button>
          <button type="button" className="auth-second" onClick={() => { setShowPasswordReset(false); setStatus({ type: 'idle', message: '' }) }} disabled={loading}>Back to Login</button>
        </form>
      ) : (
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
          <button type="button" className="auth-link" onClick={() => { setShowPasswordReset(true); setStatus({ type: 'idle', message: '' }) }}>Forgot password?</button>
        </form>
      )}
      <p className="auth-switch">New here? <Link to="/signup">Create an account</Link></p>
    </AuthPage>
  )
}

export default CustomerLoginPage

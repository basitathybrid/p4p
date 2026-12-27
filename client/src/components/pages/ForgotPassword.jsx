import { useEffect, useState } from 'react'
import config from '../../config'
import { AuthField, AuthPage, PasswordEye } from '../layout/AuthPage'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'

const US_PHONE_PATTERN = /^(\+?1)?\d{10}$/
const RESEND_SECONDS = 30

const cleanPhone = (value) => {
  const text = String(value || '').trim()
  const digits = text.replace(/\D/g, '')
  return digits && text.startsWith('+') ? `+${digits}` : digits
}

const send = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  return { ok: response.ok, code: data.code, message: data.message }
}

// Forgot password: the phone number, then the code from the text message or email with a new password.
export function ForgotPassword({ startPhone = '', onBack, onDone }) {
  const [phone, setPhone] = useState(US_PHONE_PATTERN.test(startPhone) ? startPhone : '')
  const [step, setStep] = useState('phone')
  const [via, setVia] = useState('text')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [shown, setShown] = useState(false)
  const [errors, setErrors] = useState({})
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(false)
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (!wait) return undefined
    const timer = setTimeout(() => setWait((left) => left - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const fix = (name, set) => (value) => {
    set(value)
    setErrors((current) => (current[name] ? { ...current, [name]: '' } : current))
  }
  const typePhone = fix('phone', setPhone)
  const typeCode = fix('code', setCode)
  const typePassword = fix('password', setPassword)
  const typeConfirm = fix('confirm', setConfirm)

  const run = async (work) => {
    setStatus(null)
    setLoading(true)
    try {
      await work()
    } catch {
      setStatus({ type: 'error', message: 'Something went wrong. Check your internet and try again.' })
    } finally {
      setLoading(false)
    }
  }

  const askForCode = (way) => run(async () => {
    setVia(way)
    const answer = await send(config.REST_API.Auth.ForgotPasswordCode, { phone, via: way })
    if (!answer.ok) {
      setStatus({ type: 'error', message: answer.message || 'We could not send a code right now.' })
      return
    }
    setStep('code')
    setCode('')
    setWait(RESEND_SECONDS)
    setStatus({ type: 'success', message: answer.message })
  })

  const choose = (way) => {
    if (!US_PHONE_PATTERN.test(phone)) {
      setErrors({ phone: phone ? 'Enter a valid 10-digit US phone number.' : 'This field is required.' })
      return
    }
    askForCode(way)
  }

  const handleReset = (event) => {
    event.preventDefault()
    const found = {}
    if (code.length !== 6) found.code = `Enter the 6-digit code from the ${via === 'email' ? 'email' : 'text message'}.`
    if (password.length < 8 || !password.trim()) found.password = 'Password must be at least 8 characters.'
    if (confirm !== password) found.confirm = 'Passwords do not match.'
    setErrors(found)
    if (Object.keys(found).length) return
    run(async () => {
      const answer = await send(config.REST_API.Auth.ForgotPasswordReset, { phone, code, password, via })
      if (answer.ok) {
        onDone(phone, answer.message)
        return
      }
      if (answer.code === 'CODE_INVALID') setErrors({ code: answer.message })
      else setStatus({ type: 'error', message: answer.message || 'We could not change your password right now.' })
    })
  }

  const startAgain = () => {
    setStep('phone')
    setErrors({})
    setStatus(null)
  }

  return (
    <AuthPage
      title="Reset"
      accent="Password"
      intro={step === 'phone' ? 'Enter the phone number you signed up with. We will send you a code by text or email.' : `Enter the code we sent ${via === 'email' ? 'to your account\'s email' : `to ${phone}`} and choose a new password.`}
      status={status}
    >
      {step === 'phone' ? (
        <form onSubmit={(event) => { event.preventDefault(); choose('text') }} className="auth-form" noValidate>
          <div className="auth-fields is-one">
            <AuthField label="Phone Number" icon={<UsFlag />} error={errors.phone}>
              <input name="phone" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => typePhone(cleanPhone(event.target.value))} placeholder="5551234567" aria-invalid={Boolean(errors.phone)} />
            </AuthField>
          </div>
          <button type="submit" className="auth-button" disabled={loading}><Icon name="message" /><span>{loading && via === 'text' ? 'Sending...' : 'Text Me a Code'}</span></button>
          <button type="button" className="auth-second" onClick={() => choose('email')} disabled={loading}><Icon name="mail" /><span>{loading && via === 'email' ? 'Sending...' : 'Email Me a Code'}</span></button>
          <button type="button" className="auth-link" onClick={onBack} disabled={loading}>Back to Login</button>
          <p className="auth-agree">Can't get a text or an email? Contact your game room.</p>
        </form>
      ) : (
        <form onSubmit={handleReset} className="auth-form" noValidate>
          <div className="auth-fields is-one">
            <AuthField label={via === 'email' ? 'Code from the Email' : 'Code from the Text Message'} icon={via === 'email' ? 'mail' : 'message'} error={errors.code}>
              <input name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => typeCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" aria-invalid={Boolean(errors.code)} />
            </AuthField>
            <AuthField label="New Password" icon="lock" error={errors.password}>
              <input type={shown ? 'text' : 'password'} name="new-password" autoComplete="new-password" value={password} onChange={(event) => typePassword(event.target.value)} placeholder="At least 8 characters" aria-invalid={Boolean(errors.password)} />
              <PasswordEye shown={shown} onToggle={() => setShown((visible) => !visible)} />
            </AuthField>
            <AuthField label="Confirm New Password" icon="lock" error={errors.confirm}>
              <input type={shown ? 'text' : 'password'} name="confirm-password" autoComplete="new-password" value={confirm} onChange={(event) => typeConfirm(event.target.value)} placeholder="Type it again" aria-invalid={Boolean(errors.confirm)} />
            </AuthField>
          </div>
          <button type="submit" className="auth-button" disabled={loading}><span>{loading ? 'Please wait...' : 'Save New Password'}</span><Icon name="arrowRight" /></button>
          <button type="button" className="auth-link" onClick={() => askForCode(via)} disabled={loading || wait > 0}>{wait ? `Send a new code in ${wait}s` : 'Send a new code'}</button>
          <button type="button" className="auth-link" onClick={startAgain} disabled={loading}>Change number or send it another way</button>
        </form>
      )}
    </AuthPage>
  )
}

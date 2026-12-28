import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import config from '../../config'
import { Icon } from '../ui/Icon'
import play4PerksLogo from '../../assets/play4perks-logo.png'

const MIN = 8

async function post(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

// Read once, then taken out of the address, so the secret does not stay in the browser's history.
let secret = ''
function takeSecret() {
  const found = window.location.hash.slice(1)
  if (found) {
    secret = found
    window.history.replaceState(window.history.state, '', window.location.pathname)
  }
  return secret
}

// A game room's master opens this from the private link and chooses their own password.
export function SetPasswordPage() {
  const navigate = useNavigate()
  const [token] = useState(takeSecret)
  const [who, setWho] = useState(null)
  const [gone, setGone] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    post(config.REST_API.Auth.CheckPasswordLink, { token }).then(setWho).catch((problem) => setGone(problem.message))
  }, [token])

  const save = async (event) => {
    event.preventDefault()
    if (password.length < MIN) return setError(`Use at least ${MIN} characters.`)
    if (password !== again) return setError('The two passwords are not the same.')
    setSaving(true)
    setError('')
    try {
      await post(config.REST_API.Auth.SetPassword, { token, password })
      secret = ''
      window.sessionStorage.setItem('p4p_login_done', `Password saved. Sign in with your username: ${who.username}`)
      return navigate('/supervisorlogin', { replace: true })
    } catch (problem) {
      setSaving(false)
      return setError(problem.message)
    }
  }

  const field = (label, value, set) => (
    <div className="login-field">
      <label>
        {label}
        <span className="login-input-wrap">
          <Icon name="lock" />
          <input type={shown ? 'text' : 'password'} autoComplete="new-password" value={value} maxLength={200} onChange={(event) => { set(event.target.value); setError('') }} placeholder={`At least ${MIN} characters`} />
          <button type="button" className="password-toggle" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown((now) => !now)}><Icon name={shown ? 'eye' : 'eyeOff'} /></button>
        </span>
      </label>
    </div>
  )

  return (
    <main className="customer-login-shell">
      <div className="login-glow login-glow-one" />
      <div className="login-glow login-glow-two" />
      <div className="customer-login-content">
        <img className="customer-login-logo" src={play4PerksLogo} alt="Play4Perks" />
        <section className="customer-login-card">
          <div className="signup-header customer-login-header">
            <div>
              <p className="eyebrow">{who?.gameRoom || 'P4P Account'}</p>
              <h1>Choose your <span>Password</span></h1>
              {who && <p className="customer-login-intro">Hi {who.name}. Your username is <b>{who.username}</b>.</p>}
            </div>
          </div>
          {gone && <div className="status-banner error" role="alert">{gone}</div>}
          {!who && !gone && <p role="status">Opening your link...</p>}
          {who && (
            <form onSubmit={save} className="signup-form customer-login-form" noValidate>
              {/* So password managers keep the username with the password. */}
              <input type="text" name="username" autoComplete="username" value={who.username} readOnly hidden />
              {field('New password', password, setPassword)}
              {field('New password again', again, setAgain)}
              {error && <div className="status-banner error" role="alert">{error}</div>}
              <div className="signup-actions">
                <button type="submit" className="primary-btn" disabled={saving}><span>{saving ? 'Saving...' : 'Save password'}</span><Icon name="arrowRight" /></button>
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  )
}

export default SetPasswordPage

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { gamePicture } from '../../data/popularGames'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { PageTitle, TilePicture } from '../ui/PageTitle'
import { requestJson } from './GameCredit'
import './GameLogins.css'
import { useRefreshes } from '../../live'

const API = config.REST_API.GameAccounts

function Login({ login }) {
  const [password, setPassword] = useState('')
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')

  const fetchPassword = async () => password || (await requestJson(API.Password(login.id), 'customer')).password
  const attempt = async (action) => {
    setError('')
    try { await action() } catch (problem) { setError(problem.message) }
  }
  const toggle = () => attempt(async () => setPassword(password ? '' : await fetchPassword()))
  const copy = (what) => attempt(async () => {
    const text = what === 'id' ? login.mobileId : await fetchPassword()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Some phones only allow copying right at the tap: show it, so it can be copied by hand.
      if (what === 'password') setPassword(text)
      throw new Error('Press and hold the text to copy it.')
    }
    setCopied(what)
    window.setTimeout(() => setCopied(''), 1800)
  })
  const copyButton = (what, label) => <button type="button" onClick={() => copy(what)} aria-label={`Copy ${label}`}>{copied === what ? 'Copied ✓' : 'Copy'}</button>

  return (
    <li className="gl-card">
      <div className="gl-game"><img src={gamePicture(login.game)} alt="" /><h2>{login.game}</h2></div>
      <dl>
        <div><dt>Mobile ID</dt><dd>{login.mobileId}</dd>{copyButton('id', 'Mobile ID')}</div>
        <div>
          <dt>Password</dt>
          <dd>{password || '••••••••'}</dd>
          <button type="button" onClick={toggle} aria-label={password ? 'Hide password' : 'Show password'}><Icon name={password ? 'eyeOff' : 'eye'} /></button>
          {copyButton('password', 'password')}
        </div>
      </dl>
      {login.message && <p>{login.message}</p>}
      {error && <p className="gl-error" role="alert">{error}</p>}
    </li>
  )
}

// On its own page (the staff's messages open it) and under the Perk Pass on the profile.
export function GameLogins({ alone = false }) {
  const [logins, setLogins] = useState(null)
  const [error, setError] = useState('')
  const refreshes = useRefreshes()
  useEffect(() => {
    requestJson(API.Logins, 'customer').then((data) => setLogins(data.logins)).catch((problem) => setError(problem.message))
  }, [refreshes])
  return (
    <div className="gl-page">
      {alone ? <PageTitle picture="complete" title="My Game Logins" note="Keep these private. Never share your password." /> : (
        <header className="gl-head"><h2><TilePicture name="complete" className="heading-picture" />My Game Logins</h2><p>Keep these private. Never share your password.</p></header>
      )}
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {logins?.length === 0 && <p className="gl-empty">No game logins yet. <Link to="/customer/request-account">Request a game account</Link></p>}
      {/* A login sent again starts hidden. */}
      {logins?.length > 0 && <ul className="gl-list">{logins.map((login) => <Login key={`${login.id}-${login.loginSentAt}`} login={login} />)}</ul>}
    </div>
  )
}

export function GameLoginsPage() {
  return <AppLayout route="customer"><GameLogins alone /></AppLayout>
}

import { Link } from 'react-router-dom'
import rulesPicture from '../../assets/gold/rules.svg'
import { AUTH_PICTURES } from '../../data/homePictures'
import { pictureUrl } from '../../homePictureFiles'
import { HOME_PATH } from '../../routes'
import { Icon } from '../ui/Icon'
import './AuthPage.css'

// The players' Sign Up and Sign In pages: the home page's look, filling the whole screen.
// `keepForm`: Rules opens in a new tab, so what is already filled in is not lost.
export function AuthPage({ title, accent, intro, status, keepForm = false, children }) {
  return (
    <main className="auth-page">
      <header className="auth-head">
        <Link to={HOME_PATH} className="auth-home"><span><Icon name="chevron-left" /></span>Home</Link>
        <img src="/images/p4p-logo.png" alt="Play4Perks" />
        <Link to="/rules" className="auth-rules" {...(keepForm ? { target: '_blank', rel: 'noopener' } : {})}><img src={rulesPicture} alt="" />Rules</Link>
      </header>
      <div className="auth-art" aria-hidden="true">
        {AUTH_PICTURES.map((file) => <img key={file} src={pictureUrl(file)} alt="" />)}
      </div>
      <section className="auth-body">
        <h1>{title} <span>{accent}</span></h1>
        {intro && <p className="auth-intro">{intro}</p>}
        {status?.message && (
          <div className={`auth-status is-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
            {status.message}
            {status.loginLink && <> <Link to="/login" state={status.addRoom ? { addRoom: status.addRoom } : undefined}>{status.addRoom ? 'Log In' : 'Go to Login'}</Link></>}
            {status.signupLink && <> <Link to="/signup">{status.signupLink}</Link></>}
          </div>
        )}
        {children}
      </section>
    </main>
  )
}

// One question of the form: its name, the gold box with an icon, and what is right or wrong with it.
export function AuthField({ label, icon, error, note, hint, wide = false, off = false, children }) {
  return (
    <label className={`auth-field${wide ? ' is-wide' : ''}${error ? ' has-error' : ''}${off ? ' is-off' : ''}`}>
      {label}
      <span className="auth-box">{typeof icon === 'string' ? <Icon name={icon} /> : icon}{children}</span>
      {note && <span className="auth-note"><Icon name="check" /> {note}</span>}
      {hint && !error && <span className="auth-hint">{hint}</span>}
      {error && <span className="auth-error">{error}</span>}
    </label>
  )
}

export function PasswordEye({ shown, onToggle }) {
  return (
    <button type="button" className="auth-eye" aria-label={shown ? 'Hide password' : 'Show password'} onClick={onToggle}>
      <Icon name={shown ? 'eye' : 'eyeOff'} />
    </button>
  )
}

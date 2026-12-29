import { Link, Navigate } from 'react-router-dom'
import { openSignup } from '../../openSignup'
import { AuthPage } from '../layout/AuthPage'
import { Icon } from '../ui/Icon'

function Choice({ to, icon, title, note }) {
  return (
    <Link to={to} className="auth-choice">
      <span className="auth-choice-icon"><Icon name={icon} /></span>
      <span><b>{title}</b><small>{note}</small></span>
      <Icon name="arrowRight" />
    </Link>
  )
}

// Sign Up on the home page asks this first. A game room's own link goes straight to the player's
// form, and so does someone who left to read their text code.
export function SignupChoicePage() {
  if (openSignup()) return <Navigate to="/signup" replace />
  return (
    <AuthPage title="Sign" accent="Up" intro="How do you want to join Play4Perks?">
      <nav className="auth-choices" aria-label="Sign up as">
        <Choice to="/signup" icon="user" title="Sign up as a player" note="Play your favorite games and earn rewards" />
        <Choice to="/join/gameroom" icon="crown" title="Sign up as a gameroom" note="For owners who want their gameroom on Play4Perks" />
      </nav>
      <p className="auth-switch">Already have an account? <Link to="/login">Sign In</Link></p>
    </AuthPage>
  )
}

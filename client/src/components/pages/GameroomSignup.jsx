import { useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { EMPTY_REQUEST, NOTE_MAX, requestProblems } from '../../gameroomRequest'
import { typedRoomCode } from '../../roomCode'
import { HOME_PATH } from '../../routes'
import { AuthField, AuthPage } from '../layout/AuthPage'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'

// The owner of a gameroom asks to join. It is only a request: the platform owner approves it on
// Game Room Features and then sends the private link with which the owner chooses a password.
export function GameroomSignupPage() {
  const [form, setForm] = useState(EMPTY_REQUEST)
  const [problems, setProblems] = useState({})
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)

  const change = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: name === 'roomCode' ? typedRoomCode(value) : value }))
    setProblems(({ [name]: _fixed, ...rest }) => rest)
  }
  const box = (name) => ({ name, value: form[name], onChange: change, 'aria-invalid': Boolean(problems[name]) })

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    const found = requestProblems(form)
    setProblems(found)
    const first = Object.keys(found)[0]
    if (first) {
      event.currentTarget.elements[first].focus()
      return
    }
    setSending(true)
    try {
      const response = await fetch(config.REST_API.GameroomRequests.Send, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
      })
      const data = await response.json().catch(() => null)
      if (response.ok) setSent(true)
      else if (data?.code === 'ROOM_CODE_TAKEN') setProblems({ roomCode: data.message })
      else setError(data?.message || 'We could not send your request. Please try again.')
    } catch {
      setError('We could not send your request. Please check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <AuthPage title="Request" accent="Sent">
        <div className="auth-step">
          <h2>Thank you!</h2>
          <p>We got your request for <b>{form.roomName.trim()}</b>. We will look at it and contact you by phone or email.</p>
          <Link to={HOME_PATH} className="auth-button">Back to Home</Link>
        </div>
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Gameroom" accent="Sign Up" intro="Tell us about your gameroom, we will contact you." status={{ type: 'error', message: error }} keepForm>
      <form onSubmit={submit} className="auth-form" noValidate>
        <div className="auth-fields">
          <AuthField label="Your Name" icon="user" error={problems.ownerName}>
            <input {...box('ownerName')} autoComplete="name" maxLength={255} placeholder="Owner's name" />
          </AuthField>
          <AuthField label="Phone Number" icon={<UsFlag />} error={problems.phone}>
            <input {...box('phone')} inputMode="tel" autoComplete="tel" maxLength={20} placeholder="5551234567" />
          </AuthField>
          <AuthField label="Gameroom Name" icon="crown" error={problems.roomName}>
            <input {...box('roomName')} autoComplete="organization" maxLength={120} placeholder="Your gameroom" />
          </AuthField>
          <AuthField label="Gameroom ID" icon="gamepad" error={problems.roomCode}>
            <input {...box('roomCode')} inputMode="numeric" autoComplete="off" placeholder="7 digits" />
          </AuthField>
          <AuthField label="Email Address" icon="mail" error={problems.email} wide>
            <input {...box('email')} type="email" autoComplete="email" maxLength={255} placeholder="name@example.com" />
          </AuthField>
          <label className="auth-field is-wide">
            Note (optional)
            <span className="auth-box is-tall"><textarea {...box('note')} rows={3} maxLength={NOTE_MAX} placeholder="Anything you want us to know" /></span>
          </label>
          {/* People never see this box; scripts fill it in. */}
          <input {...box('website')} className="auth-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        </div>
        <button type="submit" className="auth-button" disabled={sending}>
          <Icon name="send" /><span>{sending ? 'Sending...' : 'Send Request'}</span><Icon name="arrowRight" />
        </button>
        <p className="auth-switch">Want to play instead? <Link to="/signup">Sign up as a player</Link></p>
      </form>
    </AuthPage>
  )
}

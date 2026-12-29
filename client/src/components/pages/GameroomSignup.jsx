import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { EMPTY_REQUEST, NOTE_MAX, requestProblems } from '../../gameroomRequest'
import { prepareFeedImage } from '../../feedApi'
import { typedRoomCode } from '../../roomCode'
import { HOME_PATH } from '../../routes'
import { AuthField, AuthPage } from '../layout/AuthPage'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'

const asBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
  reader.onerror = () => reject(new Error('This picture could not be read. Try another one.'))
  reader.readAsDataURL(blob)
})

// The picture that shows the gameroom's system number: one tap to choose, and what was chosen.
function ProofBox({ proof, error, busy, onChoose }) {
  return (
    <div className={`auth-field is-wide${error ? ' has-error' : ''}`}>
      Upload Proof Showing Your System Number
      <label className={`auth-proof${proof ? ' is-chosen' : ''}`}>
        <input type="file" name="proof" accept="image/*" aria-label="Upload proof showing your system number" aria-invalid={Boolean(error)} disabled={busy} onChange={(event) => { onChoose(event.target.files[0]); event.target.value = '' }} />
        {proof ? <img src={proof.url} alt="Your proof" /> : <span className="auth-proof-icon"><Icon name="upload" /></span>}
        <span><b>{busy ? 'One moment...' : proof ? 'Picture added' : 'Choose a picture'}</b><small>{proof ? 'Tap to choose another one' : 'A photo or screenshot of your GD system'}</small></span>
      </label>
      {error && <span className="auth-error">{error}</span>}
    </div>
  )
}

// The owner of a gameroom asks to join. It is only a request: the platform owner approves it on
// Game Room Features and then sends the private link with which the owner chooses a password.
export function GameroomSignupPage() {
  const [form, setForm] = useState(EMPTY_REQUEST)
  const [problems, setProblems] = useState({})
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [proof, setProof] = useState(null)
  const [reading, setReading] = useState(false)
  useEffect(() => () => { if (proof) URL.revokeObjectURL(proof.url) }, [proof])

  const solved = (name) => setProblems(({ [name]: _fixed, ...rest }) => rest)
  const chooseProof = async (file) => {
    if (!file) return
    setReading(true)
    try {
      const { blob, type } = await prepareFeedImage(file)
      setProof({ type, data: await asBase64(blob), url: URL.createObjectURL(blob) })
      solved('proof')
    } catch (problem) {
      setProblems((current) => ({ ...current, proof: problem.message }))
    } finally {
      setReading(false)
    }
  }

  const change = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: name === 'roomCode' ? typedRoomCode(value) : value }))
    solved(name)
  }
  const box = (name) => ({ name, value: form[name], onChange: change, 'aria-invalid': Boolean(problems[name]) })

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    const found = requestProblems(form, Boolean(proof))
    setProblems(found)
    const first = Object.keys(found)[0]
    if (first) {
      event.currentTarget.elements[first].focus()
      return
    }
    setSending(true)
    try {
      const response = await fetch(config.REST_API.GameroomRequests.Send, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, proof: { type: proof.type, data: proof.data } }),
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
          <AuthField label="Gameroom Name" icon="crown" error={problems.roomName}>
            <input {...box('roomName')} autoComplete="organization" maxLength={120} placeholder="Your gameroom" />
          </AuthField>
          <AuthField label="Gameroom ID" icon="gamepad" error={problems.roomCode} hint="Please use the 7 digits of your GD system">
            <input {...box('roomCode')} inputMode="numeric" autoComplete="off" placeholder="7 digits" />
          </AuthField>
          <AuthField label="Your Full Name" icon="user" error={problems.ownerName}>
            <input {...box('ownerName')} autoComplete="name" maxLength={255} placeholder="Owner's name" />
          </AuthField>
          <AuthField label="Your Username" icon="user" error={problems.username}>
            <input {...box('username')} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={100} placeholder="To sign in with" />
          </AuthField>
          <AuthField label="Phone Number" icon={<UsFlag />} error={problems.phone}>
            <input {...box('phone')} inputMode="tel" autoComplete="tel" maxLength={20} placeholder="5551234567" />
          </AuthField>
          <AuthField label="Email Address" icon="mail" error={problems.email}>
            <input {...box('email')} type="email" autoComplete="email" maxLength={255} placeholder="Your email" />
          </AuthField>
          <AuthField label="Distributor Name / Info" icon="users" error={problems.distributor} wide>
            <input {...box('distributor')} autoComplete="off" maxLength={255} placeholder="Name and phone or email" />
          </AuthField>
          <AuthField label="Link to Your Main Promotional Page" icon="link" error={problems.promoLink} wide>
            <input {...box('promoLink')} inputMode="url" autoComplete="url" autoCapitalize="none" autoCorrect="off" spellCheck="false" maxLength={480} placeholder="facebook.com/yourgameroom" />
          </AuthField>
          <ProofBox proof={proof} error={problems.proof} busy={reading} onChoose={chooseProof} />
          <label className="auth-field is-wide">
            Note (optional)
            <span className="auth-box is-tall"><textarea {...box('note')} rows={2} maxLength={NOTE_MAX} placeholder="Anything you want us to know" /></span>
          </label>
          {/* People never see this box; scripts fill it in. */}
          <input {...box('website')} className="auth-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        </div>
        <button type="submit" className="auth-button" disabled={sending || reading}>
          <Icon name="send" /><span>{sending ? 'Sending...' : 'Send Request'}</span><Icon name="arrowRight" />
        </button>
        <p className="auth-switch">Want to play instead? <Link to="/signup">Sign up as a player</Link></p>
      </form>
    </AuthPage>
  )
}

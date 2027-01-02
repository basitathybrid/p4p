import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import config from '../../config'
import { AuthField, AuthPage, PasswordEye } from '../layout/AuthPage'
import { Icon } from '../ui/Icon'
import { UsFlag } from '../ui/UsFlag'
import { welcomeTier } from '../../tierWelcome'
import { DiamondCountdown } from '../ui/DiamondCountdown'
import { trackEvent } from '../../analytics'
import { cleanReferralCode, forgetReferralCode, isFullReferralCode, linkedReferralCode } from '../../referrals'
import { forgetSignup, keepSignup, openSignup } from '../../openSignup'
import { linkedRoomCode } from '../../gameRooms'
import { cleanRoomCode, roomProblem, typedRoomCode } from '../../roomCode'
import { RoomChoice, useRoomChoice } from '../ui/RoomChoice'
import { MOBILE_ID_HINT, MOBILE_ID_MAX, cleanMobileId, optionalMobileIdProblem } from '../../playerMobileId'

const emptyForm = {
  roomCode: '',
  name: '',
  phone: '',
  email: '',
  password: '',
  confirmPassword: '',
  playerMobileId: '',
  requestAccount: false,
  facebook: '',
  instagram: '',
  telegram: '',
  referralCode: '',
}

const sanitizePhoneInput = (value) => {
  const normalized = String(value || '').trim()
  const digits = normalized.replace(/\D/g, '')

  if (!digits) return ''

  return normalized.startsWith('+') ? `+${digits}` : digits
}

const RESEND_SECONDS = 30

const REQUIRED_SIGNUP_FIELDS = ['name', 'phone', 'email', 'password', 'confirmPassword']

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Letters, spaces, apostrophes, hyphens and periods only (no digits or symbols)
const NAME_PATTERN = /^[A-Za-z][A-Za-z '.-]*$/

// Accepts a 10-digit US number, optionally prefixed with 1 or +1
const US_PHONE_PATTERN = /^(\+?1)?\d{10}$/

const validateSignupForm = (form, roomChoice) => {
  const errors = {}

  const roomError = roomProblem(form.roomCode, roomChoice)
  if (roomError) errors.roomCode = roomError

  REQUIRED_SIGNUP_FIELDS.forEach((field) => {
    if (!String(form[field] || '').trim()) {
      errors[field] = 'This field is required.'
    }
  })

  if (!errors.name && !NAME_PATTERN.test(form.name.trim())) {
    errors.name = 'Enter a valid name using letters only.'
  }

  if (!errors.phone && !US_PHONE_PATTERN.test(form.phone.trim())) {
    errors.phone = 'Enter a valid US phone number.'
  }

  const mobileIdError = form.requestAccount ? '' : optionalMobileIdProblem(form.playerMobileId)
  if (mobileIdError) errors.playerMobileId = mobileIdError

  if (!errors.email && !EMAIL_PATTERN.test(form.email.trim())) {
    errors.email = 'Enter a valid email address.'
  }

  if (!errors.password && form.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.'
  }

  if (!errors.confirmPassword && !errors.password && form.password !== form.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.'
  }

  return errors
}

export function CustomerSignupPage() {
  const location = useLocation()
  const navigate = useNavigate()
  // The game room comes from the client's room link when there is one.
  const [form, setForm] = useState(() => ({ ...emptyForm, roomCode: linkedRoomCode(location.search), referralCode: linkedReferralCode(location.search, window.sessionStorage) }))
  const [referral, setReferral] = useState(null)
  const [referralError, setReferralError] = useState('')
  const roomChoice = useRoomChoice(form.roomCode)
  const { room } = roomChoice
  // "New Account? Request Account": the staff make the Mobile ID. Not in a room that switched these requests off.
  const canAsk = room?.accountRequests !== false
  const asked = canAsk && form.requestAccount
  const [fieldErrors, setFieldErrors] = useState({})
  const [otpCode, setOtpCode] = useState('')
  const [showPasswords, setShowPasswords] = useState({ password: false, confirmPassword: false })
  const [otpError, setOtpError] = useState('')
  // Open from the start for a friend's invite link, so the code in it is seen.
  const [showMore, setShowMore] = useState(() => Boolean(form.referralCode))
  // The sign-up waiting for its code; still here after leaving the page to read the text.
  const [waiting, setWaiting] = useState(() => (location.state?.locked ? null : openSignup()))
  const [wait, setWait] = useState(0)
  const [step, setStep] = useState(() => (waiting ? 'otp' : 'form'))
  const [status, setStatus] = useState({ type: 'idle', message: '' })
  const [loading, setLoading] = useState(false)
  const [lockoutRemaining, setLockoutRemaining] = useState(location.state?.locked ? location.state.retryAfterSeconds || 1800 : 0)

  useEffect(() => {
    if (location.state?.locked) {
      setStep('locked')
      setStatus({ type: 'error', message: 'Signup is temporarily locked after too many incorrect OTP attempts.' })
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [location.state])

  // Shows who invited them once a full referral code is there.
  useEffect(() => {
    setReferral(null)
    setReferralError('')
    if (!isFullReferralCode(form.referralCode)) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(config.REST_API.Referrals.Code(form.referralCode), { signal: controller.signal })
        .then(async (response) => {
          if (response.ok) setReferral(await response.json())
          else if (response.status === 404) setReferralError('This referral code is not working. Check it, or leave it empty.')
        })
        .catch(() => {})
    }, 350)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [form.referralCode])

  useEffect(() => {
    if (step !== 'locked' || lockoutRemaining <= 0) return undefined

    const timer = setInterval(() => {
      setLockoutRemaining((remaining) => Math.max(remaining - 1, 0))
    }, 1000)

    return () => clearInterval(timer)
  }, [step, lockoutRemaining])

  useEffect(() => {
    if (!wait) return undefined
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const stopWaiting = () => {
    forgetSignup()
    setWaiting(null)
    setOtpCode('')
  }

  // The answer when the code cannot be used any more; true when the page has moved on.
  const movedOn = (data) => {
    if (data.locked) {
      stopWaiting()
      setLockoutRemaining(data.retryAfterSeconds || 1800)
      setStatus({ type: 'error', message: `Too many incorrect attempts. Please wait ${Math.ceil((data.retryAfterSeconds || 1800) / 60)} minutes before restarting signup.` })
      setStep('locked')
      return true
    }
    if (data.code === 'SIGNUP_OVER') {
      stopWaiting()
      setStatus({ type: 'error', message: data.message })
      setStep('form')
      return true
    }
    return false
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValue = name === 'phone' ? sanitizePhoneInput(value) : name === 'roomCode' ? typedRoomCode(value) : name === 'referralCode' ? cleanReferralCode(value) : value
    setForm((current) => ({ ...current, [name]: nextValue }))
    setFieldErrors((current) => {
      if (!current[name]) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const askForAccount = (requestAccount) => {
    setForm((current) => ({ ...current, requestAccount, playerMobileId: '' }))
    setFieldErrors((current) => ({ ...current, playerMobileId: undefined }))
  }

  const handleRequestOtp = async (event) => {
    event.preventDefault()
    setStatus({ type: 'idle', message: '' })

    const errors = validateSignupForm(form, roomChoice)
    if (Object.keys(errors).length > 0) {
      if (roomChoice.failed) roomChoice.retry()
      if (errors.roomCode) event.currentTarget.elements.roomCode.scrollIntoView({ block: 'center' })
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setLoading(true)

    try {
      const response = await fetch(config.REST_API.Signup.Request, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, roomCode: cleanRoomCode(form.roomCode), playerMobileId: asked ? '' : cleanMobileId(form.playerMobileId), requestAccount: asked }),
      })

      const data = await response.json()

      if (!response.ok) {
        if (data.code === 'SIGNUP_LOCKED') {
          setLockoutRemaining(data.retryAfterSeconds || 1800)
          setStatus({ type: 'error', message: data.message || 'Signup is temporarily locked after too many incorrect OTP attempts.' })
          setStep('locked')
          return
        }

        if (data.code === 'PHONE_EXISTS') {
          setStatus({ type: 'error', message: 'This phone number already has an account.', loginLink: true })
        } else if (data.code === 'INVALID_GAME_ROOM') {
          setFieldErrors({ roomCode: data.message })
        } else if (data.code === 'INVALID_REFERRAL_CODE') {
          setFieldErrors({ referralCode: data.message })
        } else if (data.code === 'ACCOUNT_EXISTS') {
          setStatus({ type: 'error', message: data.message, loginLink: true, addRoom: data.gameRoom })
        } else {
          setStatus({ type: 'error', message: data.message || 'Unable to send OTP.' })
        }
        return
      }

      const next = { phone: form.phone, signupKey: data.signupKey, roomName: data.gameRoom?.name, asked }
      keepSignup(next)
      setWaiting(next)
      setOtpCode('')
      setWait(RESEND_SECONDS)
      setStep('otp')
      setStatus({ type: 'success', message: 'A one-time passcode has been sent to your phone.' })
    } catch (error) {
      setStatus({ type: 'error', message: 'Something went wrong while requesting the OTP.' })
    } finally {
      setLoading(false)
    }
  }

  const handleVerifyOtp = async (event) => {
    event.preventDefault()
    setStatus({ type: 'idle', message: '' })

    if (!otpCode.trim()) {
      setOtpError('This field is required.')
      return
    }

    setOtpError('')
    setLoading(true)

    try {
      const response = await fetch(config.REST_API.Signup.Verify, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: waiting.phone, signupKey: waiting.signupKey, otpCode }),
      })

      const data = await response.json()

      if (!response.ok) {
        if (movedOn(data)) return
        setStatus({ type: 'error', message: data.message || 'The OTP is invalid.' })
        return
      }

      setStatus({ type: 'success', message: 'OTP verified. Your application is now pending review.' })
      setStep('success')
      forgetSignup()
      forgetReferralCode(window.sessionStorage)
      trackEvent('sign_up', { method: 'phone' })
    } catch (error) {
      setStatus({ type: 'error', message: 'Unable to verify the OTP right now.' })
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setOtpError('')
    setLoading(true)
    try {
      const response = await fetch(config.REST_API.Signup.Resend, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: waiting.phone, signupKey: waiting.signupKey }),
      })
      const data = await response.json()
      if (response.ok) {
        keepSignup(waiting)
        setOtpCode('')
        setWait(RESEND_SECONDS)
        setStatus({ type: 'success', message: data.message })
      } else if (!movedOn(data)) setStatus({ type: 'error', message: data.message || 'We could not send a code right now.' })
    } catch (error) {
      setStatus({ type: 'error', message: 'We could not send a code right now.' })
    } finally {
      setLoading(false)
    }
  }

  const startOver = () => {
    stopWaiting()
    setForm({ ...emptyForm, roomCode: form.roomCode })
    setFieldErrors({})
    setOtpCode('')
    setOtpError('')
    setStep('form')
    setLockoutRemaining(0)
    setStatus({ type: 'idle', message: '' })
  }

  const change = (name) => ({ name, value: form[name], onChange: handleChange, 'aria-invalid': Boolean(fieldErrors[name]) })
  const eye = (name) => <PasswordEye shown={showPasswords[name]} onToggle={() => setShowPasswords((current) => ({ ...current, [name]: !current[name] }))} />
  // An unknown or unchecked ID says so at once; the rest only after trying to go on.
  const roomError = !roomChoice.chosen && (roomChoice.notFound || roomChoice.failed ? roomProblem(form.roomCode, roomChoice) : fieldErrors.roomCode)
  const referralProblem = fieldErrors.referralCode || referralError
  const moreOpen = showMore || Boolean(referralProblem)

  return (
    <AuthPage title="Rewards" accent="Application" intro={step === 'form' ? 'Create your account and start earning amazing rewards!' : ''} status={status} keepForm={step === 'form'}>
      {room?.welcomePlanned && ['form', 'success'].includes(step) && (
        <DiamondCountdown
          planned={room.welcomePlanned}
          title={step === 'success' ? `${welcomeTier(room.welcomePlanned)} starts in` : `Join now, be ${welcomeTier(room.welcomePlanned)} in`}
          note={step === 'success' ? `You will be ${welcomeTier(room.welcomePlanned)} as soon as it starts and your account is approved.` : `Every approved player becomes ${welcomeTier(room.welcomePlanned)}. Sign up now, so your account is ready.`}
        />
      )}

      {step === 'form' && (
        <form onSubmit={handleRequestOtp} className="auth-form" noValidate>
          <div className="auth-fields">
            <AuthField label="Game Room ID" icon="gamepad" error={roomError}>
              <input {...change('roomCode')} inputMode="numeric" autoComplete="off" placeholder="7 digits" aria-required="true" />
            </AuthField>
            <AuthField label="Mobile ID" icon="gamepad" error={fieldErrors.playerMobileId} off={asked}>
              <input {...change('playerMobileId')} disabled={asked} autoComplete="off" maxLength={MOBILE_ID_MAX} autoCapitalize="none" autoCorrect="off" spellCheck="false" placeholder={asked ? 'Requested' : MOBILE_ID_HINT} />
            </AuthField>
            {canAsk && (
              <div className="auth-ask">
                {asked ? <button type="button" className="auth-ask-undo" onClick={() => askForAccount(false)}>I have an ID</button> : <span>New Account?</span>}
                <button type="button" className="auth-ask-button" disabled={asked} onClick={() => askForAccount(true)}>{asked ? 'PENDING' : 'Request Account'}</button>
                {asked && <small role="status">Finish signing up and our team will set up your account.</small>}
              </div>
            )}
            <RoomChoice choice={roomChoice} missing={Boolean(fieldErrors.roomCode)} />
            <AuthField label="Full Name" icon="user" error={fieldErrors.name}>
              <input {...change('name')} autoComplete="name" placeholder="Your name" />
            </AuthField>
            <AuthField label="Phone Number" icon={<UsFlag />} error={fieldErrors.phone}>
              <input {...change('phone')} inputMode="tel" autoComplete="tel" placeholder="5551234567" />
            </AuthField>
            <AuthField label="Email Address" icon="mail" error={fieldErrors.email} wide>
              <input {...change('email')} type="email" autoComplete="email" placeholder="name@example.com" />
            </AuthField>
            <AuthField label="Password" icon="lock" error={fieldErrors.password}>
              <input {...change('password')} type={showPasswords.password ? 'text' : 'password'} autoComplete="new-password" placeholder="At least 8" />
              {eye('password')}
            </AuthField>
            <AuthField label="Confirm Password" icon="lock" error={fieldErrors.confirmPassword}>
              <input {...change('confirmPassword')} type={showPasswords.confirmPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="Type again" />
              {eye('confirmPassword')}
            </AuthField>

            <button type="button" className="auth-more" aria-expanded={moreOpen} onClick={() => setShowMore(!moreOpen)}>
              <span>Add more details (optional)<small>Facebook, Instagram, Telegram, Referral Code</small></span>
              <Icon name="chevron-down" />
            </button>
            {moreOpen && <>
              <AuthField label="Facebook Link" icon="facebook"><input {...change('facebook')} placeholder="Optional" /></AuthField>
              <AuthField label="Instagram Handle" icon="instagram"><input {...change('instagram')} placeholder="Optional" /></AuthField>
              <AuthField label="Telegram ID" icon="telegram"><input {...change('telegram')} placeholder="Optional" /></AuthField>
              <AuthField
                label="Referral Code"
                icon="gift"
                note={referral && !fieldErrors.referralCode && `${referral.inviterName} invited you${referral.friendReward ? `. You can get $${referral.friendReward} game credit after you deposit $${referral.minDeposit}` : ''}`}
                error={referralProblem}
              >
                <input {...change('referralCode')} autoComplete="off" autoCapitalize="characters" placeholder="Optional" />
              </AuthField>
            </>}
          </div>

          {/* A new tab, so what is already filled in is not lost. */}
          <p className="auth-agree">By signing up you agree to our <a href="/rules" target="_blank" rel="noopener">Rules &amp; Disclaimer</a>.</p>
          <button type="submit" className="auth-button" disabled={loading}>
            <Icon name="message" /><span>{loading ? 'Sending OTP...' : 'Send SMS OTP'}</span><Icon name="arrowRight" />
          </button>
          <p className="auth-switch">Already have an account? <Link to="/login">Sign In</Link></p>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} className="auth-step" noValidate>
          <p>Enter the 6-digit OTP sent to {waiting.phone}</p>
          <input
            className="auth-code otp-input"
            aria-label="6-digit OTP"
            aria-invalid={Boolean(otpError)}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={otpCode}
            onChange={(event) => {
              setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              if (otpError) setOtpError('')
            }}
            placeholder="123456"
          />
          {otpError && <span className="auth-error">{otpError}</span>}
          <button type="submit" className="auth-button" disabled={loading}>{loading ? 'Verifying...' : 'Verify OTP'}</button>
          <button type="button" className="auth-link" onClick={handleResend} disabled={loading || wait > 0}>{wait ? `Send a new code in ${wait}s` : 'Send a new code'}</button>
          <p className="auth-agree">You can leave to read the text and come back here. The code works for 10 minutes.</p>
          <button type="button" className="auth-second" onClick={startOver}>Restart Signup</button>
        </form>
      )}

      {step === 'locked' && (
        <div className="auth-step">
          <h2>Signup Locked</h2>
          <p>You have exceeded the OTP attempt limit. Please wait {Math.ceil(lockoutRemaining / 60)} minutes before restarting the signup flow.</p>
          <button type="button" className="auth-button" onClick={() => navigate('/login')} disabled={lockoutRemaining > 0}>Restart</button>
        </div>
      )}

      {step === 'success' && (
        <div className="auth-step">
          <h2>Application Submitted</h2>
          <p>Your signup has passed SMS verification and is now in Pending Review{waiting?.roomName || room ? ` with ${waiting?.roomName || room.name}` : ''}.</p>
          {waiting?.asked && <p>Your account request is with our team too. Log in to see your Mobile ID and password once they are ready.</p>}
          <Link to="/login" className="auth-button">Go to Login</Link>
          <button type="button" className="auth-second" onClick={startOver}>Create Another Application</button>
        </div>
      )}
    </AuthPage>
  )
}

export default CustomerSignupPage

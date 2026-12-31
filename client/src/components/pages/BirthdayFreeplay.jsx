import { tokenRole } from '../../staffRole'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { shrinkIdPhoto } from '../../bannerImage'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { useRemembered } from '../../useRemembered'
import { Icon } from '../ui/Icon'
import { cleanThresholdInput } from '../../tierThresholds'
import './BirthdayFreeplay.css'
import { TilePicture, StaffTitle } from '../ui/PageTitle'
import { BonusNotice, useBonus } from '../ui/BonusRules'
import { birthdayLimit } from '../../bonusRules'
import { TierPicture } from '../ui/TierPicture'
import giftPicture from '../../assets/gold/birthday-gift.svg'
import { easternMidnight } from '../../easternTime'
import { timeUntil } from '../../tierWelcome'
import { useRefreshes } from '../../live'
import { isOn, useRoomFeatures } from '../../roomFeatures'

function formatMoney(amount) {
  return Number(amount).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

const MAX_ID_BYTES = 10 * 1024 * 1024
const ID_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

function authHeaders(role) {
  const token = localStorage.getItem(`p4p_${tokenRole(role)}_token`)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function requestJson(url, role, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: { ...(options.body && !(options.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...options.headers, ...authHeaders(role) },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || `Request failed (${response.status}).`)
  return data
}

// Dates come as YYYY-MM-DD; show them without any time zone shift.
function formatDay(iso, options = { month: 'long', day: 'numeric', year: 'numeric' }) {
  if (!iso) return '—'
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })
}

function formatDateTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

function latestAllowedDob() {
  const now = new Date()
  return `${now.getFullYear() - 18}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function useBirthdayOptions() {
  const [options, setOptions] = useState({ idTypes: [], states: [], rejectReasons: [] })
  useEffect(() => {
    fetch(config.REST_API.Birthday.Options).then((response) => response.json()).then((data) => {
      if (data?.success) setOptions(data)
    }).catch(() => {})
  }, [])
  return options
}

function TierBadge({ tier }) {
  return <span className={`bday-tier tier-${String(tier || 'bronze').toLowerCase()}`}>{tier || 'Bronze'}</span>
}

// ===================== Player =====================

function StatusPill({ status }) {
  const labels = { none: 'Not set up', pending: 'Under review', verified: 'Verified', rejected: 'Not approved' }
  return <span className={`bday-pill is-${status}`}>{status === 'verified' && <Icon name="check" />}{labels[status] || status}</span>
}

function VerificationForm({ name, rejected, onSubmitted }) {
  const options = useBirthdayOptions()
  const [dob, setDob] = useState('')
  const [idType, setIdType] = useState('')
  const [idState, setIdState] = useState('')
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const fileInput = useRef(null)
  const selectedType = options.idTypes.find((type) => type.value === idType)

  async function chooseFile(picked) {
    setError('')
    if (!picked) return
    const chosen = await shrinkIdPhoto(picked)
    if (!ID_FILE_TYPES.includes(chosen.type)) {
      setError('Upload a JPG, PNG, WebP or PDF file.')
      return
    }
    if (chosen.size > MAX_ID_BYTES) {
      setError('The file must be 10 MB or smaller.')
      return
    }
    setFile(chosen)
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!dob) return setError('Enter your date of birth.')
    if (!idType) return setError('Choose your US ID type.')
    if (selectedType?.needsState && !idState) return setError('Choose the state that issued your ID.')
    if (!file) return setError('Upload a photo of your ID.')
    setSubmitting(true)
    try {
      const query = new URLSearchParams({ dob, idType, ...(selectedType?.needsState ? { idState } : {}) })
      const data = await requestJson(`${config.REST_API.Birthday.Upload}?${query}`, 'customer', {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': file.type },
      })
      onSubmitted(data)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="bday-form" onSubmit={submit} noValidate>
      <div className="bday-field">
        <span className="bday-field-icon" aria-hidden="true"><Icon name="user" /></span>
        <div className="bday-field-body">
          <label htmlFor="bday-name">Name on your account</label>
          <input id="bday-name" value={name} readOnly />
        </div>
      </div>

      <div className="bday-field">
        <span className="bday-field-icon" aria-hidden="true"><Icon name="calendar" /></span>
        <div className="bday-field-body">
          <label htmlFor="bday-dob">Date of birth <span aria-hidden="true">*</span></label>
          <input id="bday-dob" type="date" value={dob} max={latestAllowedDob()} min="1900-01-01" onChange={(event) => setDob(event.target.value)} required />
        </div>
      </div>

      <div className="bday-field">
        <span className="bday-field-icon" aria-hidden="true"><Icon name="card" /></span>
        <div className="bday-field-body">
          <label htmlFor="bday-type">US government ID type <span aria-hidden="true">*</span></label>
          <select id="bday-type" value={idType} onChange={(event) => { setIdType(event.target.value); setIdState('') }} required>
            <option value="">Choose your ID</option>
            {options.idTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
        </div>
      </div>

      {selectedType?.needsState && (
        <div className="bday-field">
          <span className="bday-field-icon" aria-hidden="true"><Icon name="flag" /></span>
          <div className="bday-field-body">
            <label htmlFor="bday-state">Issuing state <span aria-hidden="true">*</span></label>
            <select id="bday-state" value={idState} onChange={(event) => setIdState(event.target.value)} required>
              <option value="">Choose a state</option>
              {options.states.map((state) => <option key={state} value={state}>{state}</option>)}
            </select>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`bday-drop ${file ? 'has-file' : ''}`}
        onClick={() => fileInput.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); chooseFile(event.dataTransfer.files?.[0]) }}
      >
        <span className="bday-field-icon" aria-hidden="true"><Icon name="camera" /></span>
        <b>{file ? file.name : rejected ? 'Upload a new photo of your ID' : 'Upload a photo of your ID'}</b>
        <small>{file ? 'Click to choose a different file' : 'United States ID only · JPG, PNG, WebP or PDF · up to 10 MB'}</small>
      </button>
      <input ref={fileInput} type="file" accept={ID_FILE_TYPES.join(',')} hidden onChange={(event) => chooseFile(event.target.files?.[0])} />

      {error && <p className="bday-error" role="alert">{error}</p>}

      <button type="submit" className="bday-submit" disabled={submitting}>
        {submitting ? 'Uploading…' : rejected ? 'Submit again' : 'Submit for verification'}
      </button>
      <p className="bday-note">
        Only United States government-issued IDs are accepted. The name and date of birth must match your ID.
        Your ID photo is deleted as soon as a supervisor has checked it.
      </p>
    </form>
  )
}

// The ID check on Didit's page: one button, then the player comes back here.
function IdCheck({ idCheck, rejected }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Coming back with the browser's Back button can bring the page back as it was.
  useEffect(() => {
    const ready = () => setBusy(false)
    window.addEventListener('pageshow', ready)
    return () => window.removeEventListener('pageshow', ready)
  }, [])

  async function start() {
    setBusy(true)
    setError('')
    try {
      const { url } = await requestJson(config.REST_API.Birthday.StartCheck, 'customer', { method: 'POST' })
      window.location.assign(url)
    } catch (startError) {
      setError(startError.message)
      setBusy(false)
    }
  }

  return (
    <div className="bday-check">
      {idCheck.test && <p className="bday-test" role="note">Test mode. Don't use a real ID.</p>}
      <ol className="bday-steps">
        <li><Icon name="card" /><span>Take a photo of your US government ID</span></li>
        <li><Icon name="camera" /><span>Take a quick selfie</span></li>
        <li><Icon name="user" /><span>Come back here, usually in about 2 minutes</span></li>
      </ol>
      {error && <p className="bday-error" role="alert">{error}</p>}
      <button type="button" className="bday-submit" disabled={busy} onClick={start}>{busy ? 'Opening…' : rejected ? 'Try again' : 'Verify my birthday'}</button>
      <p className="bday-note">You must be 18 or older. The name on your ID must match your account. Didit, our ID checking partner, does the check on its own secure page.</p>
      <p className="bday-note">By tapping the button, you agree that Didit uses your ID and your selfie for this check. <Link to="/customer/rules?part=privacy">Read our Privacy page</Link></p>
    </div>
  )
}

// What players are told they get. Staff still type the amount when they mark it given.
const BIRTHDAY_AMOUNTS = [['Bronze', 25], ['Silver', 50], ['Gold', 75], ['Diamond', 125]]

function BirthdayAmounts() {
  return (
    <ul className="bday-amounts" aria-label="Birthday free play for each tier">
      {BIRTHDAY_AMOUNTS.map(([tier, amount]) => (
        <li key={tier}><TierPicture tier={tier} /><span>{tier}</span><b>${amount}</b></li>
      ))}
    </ul>
  )
}

// The top of the page, instead of the home banner: the name, what it is, and the gift.
function BirthdayHero({ rewards }) {
  return (
    <header className="bday-hero">
      <svg className="bday-waves" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="bday-wave" gradientUnits="userSpaceOnUse" x1="236" x2="400"><stop offset="0" stopColor="#f0a6ff" stopOpacity="0" /><stop offset=".3" stopColor="#f0a6ff" /><stop offset=".8" stopColor="#ffc9f4" /><stop offset="1" stopColor="#f0a6ff" stopOpacity=".2" /></linearGradient>
        </defs>
        <path d="M236 120C276 84 316 104 350 112 376 116 392 98 400 78" />
      </svg>
      <div>
        {rewards ? <h1>Birthday <em>Rewards</em></h1> : <h1>Verify <em>Birthday</em></h1>}
        <p>{rewards ? 'Free play every year. The higher your tier on your birthday, the more you get.' : 'One check of your ID unlocks your free rewards.'}</p>
      </div>
      <img src={giftPicture} alt="" width="340" height="300" />
    </header>
  )
}

// Days, hours, minutes and seconds to the start of the birthday, US Eastern time.
// onEnd is called when it starts.
function BirthdayCountdown({ date, onEnd }) {
  const [now, setNow] = useState(() => Date.now())
  const left = timeUntil(easternMidnight(date), now)
  const over = !left
  const end = useRef(onEnd)
  end.current = onEnd

  useEffect(() => {
    if (over) { end.current(); return undefined }
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [over])

  if (over) return null
  const parts = [['Days', left.days], ['Hours', left.hours], ['Min', left.minutes], ['Sec', left.seconds]]
  return (
    <div className="bday-countdown" role="timer" aria-label={`${left.days} days and ${left.hours} hours left`}>
      {parts.map(([unit, value]) => <span key={unit} aria-hidden="true"><b>{String(value).padStart(2, '0')}</b>{unit}</span>)}
    </div>
  )
}

function BirthdayFreeplayCard({ rewards }) {
  const bonus = useBonus()
  const locked = bonus?.enough === false
  const [state, setState] = useRemembered('birthdayPage')
  const refreshes = useRefreshes()
  const [error, setError] = useState('')

  // Back from the ID check, Didit adds its own words to the address. They are only a reason to
  // look: the server asks Didit for the result itself.
  const load = useCallback(async () => {
    const back = new URLSearchParams(window.location.search)
    const returned = back.has('verificationSessionId')
    try {
      const data = returned
        ? await requestJson(`${config.REST_API.Birthday.RefreshCheck}?${new URLSearchParams({ status: back.get('status') || '' })}`, 'customer', { method: 'POST' })
        : await requestJson(config.REST_API.Birthday.Me, 'customer')
      setState((current) => ({ ...current, ...data }))
      setError('')
      if (returned) window.history.replaceState(window.history.state, '', window.location.pathname)
    } catch (loadError) {
      setError(loadError.message)
    }
  }, [setState])

  useEffect(() => { load() }, [load, refreshes])

  // The result can take a moment after the player is back.
  const checking = Boolean(state?.idCheck?.checking)
  useEffect(() => {
    if (!checking) return undefined
    const look = () => requestJson(config.REST_API.Birthday.RefreshCheck, 'customer', { method: 'POST' }).then((data) => setState((current) => ({ ...current, ...data }))).catch(() => {})
    const timer = window.setInterval(look, 6000)
    return () => window.clearInterval(timer)
  }, [checking, setState])

  if (error && !state) return <div className="status-banner error" role="alert">{error}</div>
  if (!state) return <GlobalLoader message="Loading..." />

  const form = <VerificationForm name={state.name} rejected={state.status === 'rejected'} onSubmitted={(data) => setState((current) => ({ ...current, ...data }))} />
  const canVerify = ['none', 'rejected'].includes(state.status)

  return (
    <section className="bday-card" aria-labelledby="bday-title">
      <h2 id="bday-title">{canVerify ? 'Verify Your Birthday' : 'Your Birthday'} <StatusPill status={canVerify && checking ? 'pending' : state.status} /></h2>

      {canVerify && checking && (
        <div className="bday-checking" role="status">
          <span className="bday-spinner" aria-hidden="true" />
          <b>Checking your ID…</b>
          <span>This usually takes a minute. You can leave this page; we'll send you a notification.</span>
        </div>
      )}

      {canVerify && !checking && locked && <p className="bday-sub">You can verify your birthday here once you have loaded $25 in total.</p>}

      {canVerify && !checking && !locked && (state.status === 'none' || state.status === 'rejected') && (
        <>
          <p className="bday-sub">
            {state.status === 'rejected'
              ? "We couldn't verify your ID. Please fix the issue below and try again."
              : bonus?.idCheck ? `Verify your birthday once to unlock all free rewards${rewards ? ', and get free play every year on your birthday' : ''}.` : 'Verify your birthday once and get free play every year on your birthday.'}
          </p>
          {state.status === 'rejected' && <div className="bday-reason"><b>Reason:</b> {state.rejectReason}</div>}
          {state.idCheck ? <IdCheck idCheck={state.idCheck} rejected={state.status === 'rejected'} /> : form}
        </>
      )}

      {state.status === 'pending' && (
        <>
          <p className="bday-sub">Thanks! A supervisor is checking your ID. This usually takes less than a day.</p>
          <div className="bday-info"><span>Date of birth</span><b>{formatDay(state.dateOfBirth)}</b></div>
          <div className="bday-info"><span>ID submitted</span><b>{state.idTypeLabel} · {formatDateTime(state.submittedAt)}</b></div>
          <p className="bday-note">We'll send you a notification when it's approved.</p>
        </>
      )}

      {state.status === 'verified' && (
        <>
          {!rewards ? <p className="bday-sub">You're all set! Your birthday is verified.</p> : state.isBirthdayToday ? (
            <div className="bday-big is-today">
              <TilePicture name="birthday" className="is-row" />
              <span>Happy birthday!</span>
              <b>{state.thisYear?.status === 'given'
                ? (state.thisYear.amount != null ? `Your ${formatMoney(state.thisYear.amount)} freeplay has been added` : 'Your freeplay has been added')
                : locked || bonus?.left === 0 ? 'Have a great day!' : 'Your freeplay is being added today'}</b>
              <span>{state.thisYear?.status === 'given' ? 'Enjoy your game!' : locked ? 'Load enough to unlock your birthday freeplay.' : bonus?.left === 0 ? 'You already got all your free rewards for now.' : 'A supervisor will add it to your game account today.'}</span>
            </div>
          ) : (
            <>
              <p className="bday-sub">You're all set! Your birthday free play is added to your account every year.</p>
              <div className="bday-big">
                <span className="bday-next">Next birthday freeplay</span>
                <b>{formatDay(state.nextBirthday.date)}</b>
                <span className="bday-days">in {state.nextBirthday.daysUntil} {state.nextBirthday.daysUntil === 1 ? 'day' : 'days'}</span>
                <BirthdayCountdown date={state.nextBirthday.date} onEnd={load} />
              </div>
            </>
          )}
          <div className="bday-dob"><Icon name="calendar" /><div><span>Date of Birth</span><b>{formatDay(state.dateOfBirth)}</b></div><em><Icon name="lock" /> Locked</em></div>
          <p className="bday-help"><Icon name="headset" /><span>Need to fix your birth date? Contact support. Only a supervisor can change it.</span></p>
        </>
      )}
    </section>
  )
}

export function CustomerBirthdayPage() {
  const { features } = useRoomFeatures('customer')
  const rewards = isOn(features, 'birthday_freeplay')
  return (
    <AppLayout route="customer">
      <div className="bday-page">
        <BirthdayHero rewards={rewards} />
        <BonusNotice />
        {rewards && <BirthdayAmounts />}
        <BirthdayFreeplayCard rewards={rewards} />
      </div>
    </AppLayout>
  )
}

// ===================== Supervisor: ID verifications =====================

function IdImage({ verification }) {
  const [url, setUrl] = useState(null)
  const [error, setError] = useState('')
  const [enlarged, setEnlarged] = useState(false)
  // Asked for only when staff scroll near it: many big photos at once made every one of them slow.
  const [near, setNear] = useState(false)
  const placeRef = useRef(null)
  useEffect(() => {
    if (!placeRef.current) return undefined
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setNear(true); watch.disconnect() } }, { rootMargin: '400px 0px' })
    watch.observe(placeRef.current)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    if (!verification.hasImage || !near) return undefined
    let objectUrl
    const controller = new AbortController()
    fetch(config.REST_API.Birthday.VerificationImage(verification.id), { headers: authHeaders('supervisor'), signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('This ID photo is no longer available.')
        objectUrl = URL.createObjectURL(await response.blob())
        setUrl(objectUrl)
      })
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message) })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [verification.hasImage, verification.id, near])

  if (!verification.hasImage) return <div className="bday-id-image is-empty">{verification.checkedWith === 'didit' ? 'No photo came with this check. If you are not sure, reject it and the player can try again.' : 'ID photo deleted'}</div>
  if (error) return <div className="bday-id-image is-empty">{error}</div>
  if (!url) return <div ref={placeRef} className="bday-id-image is-empty">Loading ID…</div>

  if (verification.imageType === 'application/pdf') {
    return (
      <div className="bday-id-image">
        <iframe src={url} title={`ID for ${verification.name}`} />
        <a className="bday-id-zoom" href={url} target="_blank" rel="noopener noreferrer">Open PDF</a>
      </div>
    )
  }

  return (
    <>
      <button type="button" className="bday-id-image" onClick={() => setEnlarged(true)} aria-label={`Enlarge ID for ${verification.name}`}>
        <img src={url} alt={`ID uploaded by ${verification.name}`} />
        <span className="bday-id-zoom">🔍 Click to enlarge</span>
      </button>
      {enlarged && (
        <div className="bday-lightbox" role="dialog" aria-modal="true" aria-label="ID photo">
          <button type="button" className="bday-lightbox-close" onClick={() => setEnlarged(false)} aria-label="Close">×</button>
          <img src={url} alt={`ID uploaded by ${verification.name}`} />
        </div>
      )}
    </>
  )
}

function VerificationCard({ verification, rejectReasons, onDone }) {
  const [checks, setChecks] = useState({ usId: false, nameMatches: false, dobMatches: false })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const allChecked = checks.usId && checks.nameMatches && checks.dobMatches
  const fromCheck = verification.checkedWith === 'didit'

  async function act(kind) {
    setBusy(true)
    setError('')
    try {
      const url = kind === 'approve' ? config.REST_API.Birthday.Approve(verification.id) : config.REST_API.Birthday.Reject(verification.id)
      await requestJson(url, 'supervisor', { method: 'POST', body: JSON.stringify(kind === 'approve' ? checks : { reason }) })
      notifyAuditLogUpdated()
      onDone(kind === 'approve' ? `${verification.name}'s birthday is verified.` : `${verification.name}'s ID was rejected. They can upload again.`)
    } catch (actError) {
      setError(actError.message)
      setBusy(false)
    }
  }

  const toggle = (key) => setChecks((current) => ({ ...current, [key]: !current[key] }))

  return (
    <article className="bday-verify-card">
      <div>
        <IdImage verification={verification} />
        <p className="bday-muted small">{fromCheck ? 'Checked by Didit' : 'Uploaded'} {formatDateTime(verification.submittedAt)} · deleted after your decision</p>
      </div>
      <div>
        {verification.checkNote && <div className="bday-reason"><b>Why it needs you:</b> {verification.checkNote}</div>}
        <table className="bday-compare">
          <thead><tr><th scope="col" /><th scope="col">{fromCheck ? 'Details' : 'On the account'}</th></tr></thead>
          <tbody>
            <tr><th scope="row">{fromCheck ? 'Name on the account' : 'Name'}</th><td>{verification.name}</td></tr>
            {fromCheck && <tr><th scope="row">Name on the ID</th><td>{verification.idName || 'Could not be read'}</td></tr>}
            <tr><th scope="row">{fromCheck ? 'Date of birth on the ID' : 'Date of birth'}</th><td>{formatDay(verification.dateOfBirth)}</td></tr>
            <tr><th scope="row">ID type</th><td>{verification.idTypeLabel}{verification.idState ? ` · ${verification.idState}` : ''}</td></tr>
            <tr><th scope="row">Phone</th><td>{verification.phone}</td></tr>
            <tr><th scope="row">Tier</th><td><TierBadge tier={verification.tier} /></td></tr>
          </tbody>
        </table>

        <fieldset className="bday-checks">
          <legend>Check the ID before approving</legend>
          <label><input type="checkbox" checked={checks.usId} onChange={() => toggle('usId')} /> <span>This is a valid, unexpired <b>United States</b> government ID</span></label>
          <label><input type="checkbox" checked={checks.nameMatches} onChange={() => toggle('nameMatches')} /> <span>The name matches the account</span></label>
          <label><input type="checkbox" checked={checks.dobMatches} onChange={() => toggle('dobMatches')} /> <span>{fromCheck ? 'The date of birth above matches the ID photo' : 'The date of birth matches'}</span></label>
        </fieldset>

        {error && <p className="bday-error" role="alert">{error}</p>}

        <div className="bday-actions">
          <button type="button" className="bday-btn is-ok" disabled={!allChecked || busy} onClick={() => act('approve')}>✓ Approve</button>
          <span className="bday-spacer" />
          <select value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Reason for rejecting">
            <option value="">Reason for rejecting…</option>
            {rejectReasons.map((item) => <option key={item.value} value={item.value}>{item.text}</option>)}
          </select>
          <button type="button" className="bday-btn is-no" disabled={!reason || busy} onClick={() => act('reject')}>✕ Reject</button>
        </div>
      </div>
    </article>
  )
}

// Staff see a waiting ID's account details only: no photo, no checks, no approve or reject.
function VerificationSummary({ verification }) {
  return (
    <article className="bday-verify-card is-read-only">
      <div>
        <table className="bday-compare">
          <thead><tr><th scope="col" /><th scope="col">On the account</th></tr></thead>
          <tbody>
            <tr><th scope="row">Name</th><td>{verification.name}</td></tr>
            <tr><th scope="row">Date of birth</th><td>{formatDay(verification.dateOfBirth)}</td></tr>
            <tr><th scope="row">ID type</th><td>{verification.idTypeLabel}{verification.idState ? ` · ${verification.idState}` : ''}</td></tr>
            <tr><th scope="row">Phone</th><td>{verification.phone}</td></tr>
            <tr><th scope="row">Tier</th><td><TierBadge tier={verification.tier} /></td></tr>
          </tbody>
        </table>
        <p className="bday-muted small">Uploaded {formatDateTime(verification.submittedAt)} · waiting for a supervisor</p>
      </div>
    </article>
  )
}

export function SupervisorIdVerificationsPage({ role = 'supervisor' }) {
  const readOnly = role !== 'supervisor'
  const options = useBirthdayOptions()
  const [tab, setTab] = useState('pending')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await requestJson(`${config.REST_API.Birthday.Verifications}?status=${tab}`, role)
      setItems(data.verifications)
      setError('')
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }, [tab, role])

  useEffect(() => { load() }, [load])

  return (
    <AppLayout route={role}>
      <div className="page-header compact staff-title-header"><StaffTitle picture="ids">ID Verifications</StaffTitle></div>
      <p className="bday-intro">Players verify their birthday with a US government ID. {readOnly ? 'A supervisor compares it with the account and approves or rejects it.' : 'Compare it with the account, then approve or reject it.'} The photo is deleted either way.</p>
      {readOnly && <p className="staff-view-only-note"><Icon name="lock" /> View only. Only supervisors can approve or reject IDs.</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      {error && <div className="status-banner error" role="alert">{error}</div>}

      <div className="bday-tabs" role="tablist">
        {[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => { setTab(value); setStatus('') }}>{label}</button>
        ))}
      </div>

      {loading && <p className="bday-muted">Loading…</p>}
      {!loading && !items.length && <p className="bday-muted">{tab === 'pending' ? 'No IDs waiting. All clear.' : 'Nothing here yet.'}</p>}

      {tab === 'pending' ? (
        <div className="bday-verify-list">
          {items.map((verification) => readOnly ? (
            <VerificationSummary key={verification.id} verification={verification} />
          ) : (
            <VerificationCard
              key={verification.id}
              verification={verification}
              rejectReasons={options.rejectReasons}
              onDone={(message) => { setStatus(message); load() }}
            />
          ))}
        </div>
      ) : items.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Player</th><th>Tier</th><th>Date of birth</th><th>ID type</th><th>{tab === 'approved' ? 'Approved' : 'Rejected'}</th>{tab === 'rejected' && <th>Reason</th>}</tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}<br /><small>{item.phone}</small></td>
                  <td><TierBadge tier={item.tier} /></td>
                  <td>{formatDay(item.dateOfBirth)}</td>
                  <td>{item.idTypeLabel}{item.idState ? ` · ${item.idState}` : ''}</td>
                  <td>{formatDateTime(item.reviewedAt)}<br /><small>by {item.reviewedBy}</small></td>
                  {tab === 'rejected' && <td>{item.rejectReason}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppLayout>
  )
}

// ===================== Supervisor: birthday freeplay =====================

function GiveRow({ grant, onDone, readOnly }) {
  const [amount, setAmount] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const limit = birthdayLimit(grant.bonus)
  const valid = Number(amount) > 0 && !limit?.stop

  // The player is told the amount as soon as it is marked given, so the supervisor checks
  // it once more first ("Give Sara $25.00?") to catch a typo like 250 for 25.
  async function give() {
    setBusy(true)
    setError('')
    try {
      await requestJson(config.REST_API.Birthday.Give(grant.id), 'supervisor', { method: 'POST', body: JSON.stringify({ amount: Number(amount) }) })
      notifyAuditLogUpdated()
      onDone(`${formatMoney(amount)} birthday freeplay for ${grant.name} marked as given. ${grant.name.split(' ')[0]} has been notified.`)
    } catch (giveError) {
      setError(giveError.message)
      setConfirming(false)
      setBusy(false)
    }
  }

  return (
    <tr className={confirming ? 'bday-confirming' : undefined}>
      <td><b>{grant.name}</b><br /><small>{grant.phone}</small></td>
      <td><TierBadge tier={grant.tier} /></td>
      <td>
        {grant.isToday ? 'Today' : <span className="bday-late">Missed · {formatDay(grant.birthdayDate, { month: 'short', day: 'numeric' })}</span>}
        {grant.turning ? <><br /><small>turns {grant.turning}</small></> : null}
      </td>
      <td>{grant.playerId || '—'}</td>
      {readOnly ? <td colSpan={2}><span className="bday-muted">Waiting for a supervisor</span></td> : <>
      <td>
        <label className="bday-amount">
          <span aria-hidden="true">$</span>
          <input type="text" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} disabled={confirming} onChange={(event) => setAmount(cleanThresholdInput(event.target.value))} aria-label={`Freeplay amount for ${grant.name}`} />
        </label>
        {limit && <small className="bday-limit">{limit.text}</small>}
        {error && <small className="bday-error">{error}</small>}
      </td>
      <td>
        {confirming ? (
          <div className="bday-confirm" role="group" aria-label={`Confirm freeplay for ${grant.name}`}>
            <span>Give <b>{grant.name}</b> ({grant.tier || 'Bronze'}) <b>{formatMoney(amount)}</b>? They'll be notified.</span>
            <span className="bday-row-actions">
              <button type="button" className="bday-btn is-ok" disabled={busy} onClick={give}>{busy ? 'Saving...' : 'Yes, give it'}</button>
              <button type="button" className="bday-btn" disabled={busy} onClick={() => setConfirming(false)}>Back</button>
            </span>
          </div>
        ) : (
          <button type="button" className="bday-btn is-ok" disabled={!valid} onClick={() => { setError(''); setConfirming(true) }}>Mark as given</button>
        )}
      </td>
      </>}
    </tr>
  )
}

function BirthdayRow({ birthday, onDone, readOnly }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(birthday.dateOfBirth)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    try {
      await requestJson(config.REST_API.Birthday.ChangeBirthday(birthday.phone), 'supervisor', { method: 'PUT', body: JSON.stringify({ dateOfBirth: value }) })
      notifyAuditLogUpdated()
      onDone(`${birthday.name}'s birth date was changed.`)
    } catch (saveError) {
      setError(saveError.message)
      setBusy(false)
    }
  }

  return (
    <tr>
      <td><b>{birthday.name}</b><br /><small>{birthday.phone}</small></td>
      <td><TierBadge tier={birthday.tier} /></td>
      <td>
        {editing ? (
          <>
            <input className="bday-date-edit" type="date" value={value} max={latestAllowedDob()} onChange={(event) => setValue(event.target.value)} aria-label={`New birth date for ${birthday.name}`} />
            {error && <><br /><small className="bday-error">{error}</small></>}
          </>
        ) : formatDay(birthday.dateOfBirth)}
      </td>
      <td>{formatDay(birthday.nextBirthday.date)}<br /><small>{birthday.nextBirthday.daysUntil === 0 ? 'today' : `in ${birthday.nextBirthday.daysUntil} days`}</small></td>
      <td>{birthday.verifiedBy}<br /><small>{formatDateTime(birthday.verifiedAt)}</small>{birthday.updatedBy && <><br /><small>Changed by {birthday.updatedBy}</small></>}</td>
      {!readOnly && <td>
        {editing ? (
          <span className="bday-row-actions">
            <button type="button" className="bday-btn is-ok" disabled={busy || !value} onClick={save}>Save</button>
            <button type="button" className="bday-btn" onClick={() => { setEditing(false); setValue(birthday.dateOfBirth); setError('') }}>Cancel</button>
          </span>
        ) : (
          <button type="button" className="bday-btn" onClick={() => setEditing(true)}>Change date</button>
        )}
      </td>}
    </tr>
  )
}

export function SupervisorBirthdayFreeplayPage({ role = 'supervisor' }) {
  const readOnly = role !== 'supervisor'
  const [tab, setTab] = useState('give')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const url = tab === 'birthdays'
        ? config.REST_API.Birthday.Birthdays
        : `${config.REST_API.Birthday.Freeplay}${tab === 'given' ? '?tab=given' : ''}`
      setData(await requestJson(url, role))
      setError('')
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }, [tab, role])

  useEffect(() => { load() }, [load])

  const done = (message) => { setStatus(message); load() }
  const rows = tab === 'birthdays' ? data?.birthdays || [] : data?.grants || []
  const todayLabel = data?.today ? formatDay(data.today, { weekday: 'long', month: 'short', day: 'numeric' }) : ''

  return (
    <AppLayout route={role}>
      <div className="page-header compact staff-title-header"><StaffTitle picture="birthday">Birthday Freeplay</StaffTitle></div>
      <p className="bday-intro">
        Players with a verified birthday show up here on their birthday (US Eastern time). {readOnly ? 'A supervisor adds their freeplay in the game and marks it as given.' : 'Add their freeplay in the game, enter the amount and mark it as given.'} Each player can only get it once a year.
      </p>
      {readOnly && <p className="staff-view-only-note"><Icon name="lock" /> View only. Only supervisors can give freeplay or change birth dates.</p>}
      {status && <div className="status-banner success" role="status">{status}</div>}
      {error && <div className="status-banner error" role="alert">{error}</div>}

      <section className="supervisor-audit-panel card-light">
        <div className="supervisor-audit-heading">
          <div className="bday-tabs" role="tablist">
            {[['give', 'To give'], ['given', 'Given'], ['birthdays', 'Verified birthdays']].map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => { setTab(value); setStatus(''); setData(null) }}>{label}</button>
            ))}
          </div>
          {tab === 'give' && todayLabel && <span className="secondary-badge">Today · {todayLabel} (Eastern)</span>}
        </div>

        {loading && !data && <p className="bday-muted">Loading…</p>}
        {data && !rows.length && (
          <p className="bday-muted">
            {tab === 'give' ? 'No birthday freeplay to give right now.' : tab === 'given' ? 'No birthday freeplay given yet.' : 'No verified birthdays yet.'}
          </p>
        )}

        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="data-table bday-table">
              {tab === 'give' && (
                <>
                  <thead><tr><th>Player</th><th>Tier</th><th>Birthday</th><th>Player ID</th>{readOnly ? <th colSpan={2}>Status</th> : <><th>Amount</th><th /></>}</tr></thead>
                  <tbody>{rows.map((grant) => <GiveRow key={grant.id} grant={grant} onDone={done} readOnly={readOnly} />)}</tbody>
                </>
              )}
              {tab === 'given' && (
                <>
                  <thead><tr><th>Player</th><th>Tier when given</th><th>Birthday</th><th>Amount</th><th>Given</th></tr></thead>
                  <tbody>
                    {rows.map((grant) => (
                      <tr key={grant.id}>
                        <td><b>{grant.name}</b><br /><small>{grant.phone}</small></td>
                        <td>{grant.givenTier ? <TierBadge tier={grant.givenTier} /> : <span title="Given before tiers were saved with freeplay">—</span>}</td>
                        <td>{formatDay(grant.birthdayDate)}</td>
                        <td>{grant.amount == null ? '—' : formatMoney(grant.amount)}</td>
                        <td>{formatDateTime(grant.givenAt)}<br /><small>by {grant.givenBy}</small></td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {tab === 'birthdays' && (
                <>
                  <thead><tr><th>Player</th><th>Tier</th><th>Date of birth</th><th>Next birthday</th><th>Verified by</th>{!readOnly && <th />}</tr></thead>
                  <tbody>{rows.map((birthday) => <BirthdayRow key={birthday.phone} birthday={birthday} onDone={done} readOnly={readOnly} />)}</tbody>
                </>
              )}
            </table>
          </div>
        )}
      </section>
    </AppLayout>
  )
}

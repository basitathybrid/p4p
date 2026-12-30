import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { niceUsPhone } from '../../gameroomRequest'
import { useRefreshes } from '../../live'
import { requestJson } from '../pages/GameCredit'
import { Popup } from './Popup'

// The player changes their own phone number, from their profile: the new number and their password,
// then the code texted to that number. Their game room approves it (server/phoneChange.js).

const API = config.REST_API.Customer.PhoneChange
const RESEND_SECONDS = 30
const digitsOf = (value) => value.replace(/\D/g, '').replace(/^1(?=\d{10})/, '')
const send = (path, body) => requestJson(`${API}${path}`, 'customer', { method: 'POST', body: JSON.stringify(body) })

function AskForm({ onAsked }) {
  const [step, setStep] = useState('number')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (!wait) return undefined
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  const newPhone = digitsOf(phone)
  const run = async (work) => {
    setBusy(true)
    setError('')
    try { await work() } catch (problem) { setError(problem.message) } finally { setBusy(false) }
  }
  const askCode = () => run(async () => {
    if (newPhone.length !== 10) throw new Error('Enter a valid 10-digit US phone number.')
    if (!password) throw new Error('Enter your password.')
    await send('/code', { newPhone, password })
    setStep('code')
    setCode('')
    setWait(RESEND_SECONDS)
  })
  const confirm = () => run(async () => {
    if (code.length < 4) throw new Error('Enter the code from the text message.')
    onAsked((await send('/confirm', { newPhone, password, code })).request)
  })

  if (step === 'number') {
    return (
      <>
        <p>Your points, tier and game rooms stay with you. Use the same number you use on PayFe, so your deposits count.</p>
        <form noValidate onSubmit={(event) => { event.preventDefault(); askCode() }}>
          <label>New phone number
            <input type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} placeholder="(555) 123-4567" disabled={busy} onChange={(event) => setPhone(event.target.value)} />
          </label>
          <label>Your password
            <input type="password" autoComplete="current-password" value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="pp-error" role="alert">{error}</p>}
          <button type="submit" className="pp-save" disabled={busy}>{busy ? 'Sending…' : 'Text me a code'}</button>
        </form>
      </>
    )
  }
  return (
    <>
      <p>We sent a code to <b>{niceUsPhone(newPhone)}</b>.</p>
      <form noValidate onSubmit={(event) => { event.preventDefault(); confirm() }}>
        <label>Code from the text message
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} placeholder="123456" disabled={busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
        </label>
        {error && <p className="pp-error" role="alert">{error}</p>}
        <button type="submit" className="pp-save" disabled={busy}>{busy ? 'One moment…' : 'Send to my game room'}</button>
        <div className="pp-links">
          <button type="button" disabled={busy || wait > 0} onClick={askCode}>{wait ? `New code in ${wait}s` : 'Send a new code'}</button>
          <button type="button" disabled={busy} onClick={() => { setStep('number'); setError('') }}>Change the number</button>
        </div>
      </form>
    </>
  )
}

function Waiting({ request, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancel = async () => {
    setBusy(true)
    try { onChange((await requestJson(API, 'customer', { method: 'DELETE' })).request) } catch (problem) { setError(problem.message); setBusy(false) }
  }
  return (
    <>
      <p>Your game room is checking your new number, <b>{niceUsPhone(request.newPhone)}</b>.</p>
      <p>Keep using your old number until then. When it is approved, log in with the new number and the same password.</p>
      {error && <p className="pp-error" role="alert">{error}</p>}
      <div className="pp-links"><button type="button" disabled={busy} onClick={cancel}>{busy ? 'One moment…' : 'Cancel this change'}</button></div>
    </>
  )
}

export function PhoneChange() {
  const [request, setRequest] = useState(null)
  const [open, setOpen] = useState(false)
  const refreshes = useRefreshes()
  const load = useCallback(() => requestJson(API, 'customer').then((data) => setRequest(data.request)).catch(() => { /* the button still opens the form */ }), [])
  useEffect(() => { load() }, [load, refreshes])
  const waiting = request?.status === 'pending'
  return (
    <>
      <button type="button" className={`pp-change${waiting ? ' is-waiting' : ''}`} aria-label={waiting ? 'Your new phone number is being checked' : 'Change my phone number'} onClick={() => setOpen(true)}>{waiting ? 'Waiting' : 'Change'}</button>
      {open && (
        <Popup className="pp-form" labelledBy="pp-phone-title" onClose={() => setOpen(false)}>
          <h2 id="pp-phone-title">{waiting ? 'Waiting for approval' : 'Change phone number'}</h2>
          {request?.status === 'rejected' && <p className="pp-error">Your game room did not approve your last change. Write to them if you have a question.</p>}
          {waiting ? <Waiting request={request} onChange={setRequest} /> : <AskForm onAsked={setRequest} />}
        </Popup>
      )}
    </>
  )
}

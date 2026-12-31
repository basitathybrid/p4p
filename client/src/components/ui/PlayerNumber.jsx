import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { niceUsPhone } from '../../gameroomRequest'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import './PlayerNumber.css'

// The phone number in a player's record. It is the player's login, so it is not a box among the others:
// "Change" asks for the new number, and then once more before anything moves.
export function PlayerNumber({ customer, onChanged }) {
  const [step, setStep] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const box = useRef(null)
  useEffect(() => { if (step) box.current?.scrollIntoView({ block: 'nearest' }) }, [step])

  const close = () => { setStep(''); setTyped(''); setError('') }
  const digits = typed.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')

  function check(event) {
    event.preventDefault()
    if (digits.length !== 10) return setError('Enter the new number with its 10 digits.')
    if (`1${digits}` === customer.phone) return setError('This is already their phone number.')
    setError('')
    setStep('sure')
  }

  async function save() {
    setBusy(true)
    setError('')
    try {
      const { newPhone } = await requestJson(config.REST_API.Supervisor.PlayerNumber(customer.phone), 'supervisor', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newPhone: digits }),
      })
      onChanged(newPhone)
    } catch (problem) {
      setError(problem.message)
      setStep('type')
    }
    setBusy(false)
  }

  return (
    <div className="player-number" ref={box}>
      <div className="player-number-now">
        <span><small>Phone Number</small><b>{niceUsPhone(customer.phone)}</b></span>
        {!step && <button type="button" onClick={() => setStep('type')}><Icon name="edit" /> Change</button>}
      </div>
      {step === 'type' && (
        <form onSubmit={check} noValidate>
          <label><span>New phone number</span>
            <input type="tel" inputMode="tel" name="new-player-number" autoComplete="off" autoFocus placeholder="(555) 123-4567" maxLength={20} value={typed} onChange={(event) => { setTyped(event.target.value); setError('') }} />
          </label>
          <div><button type="submit" className="is-main">Next</button><button type="button" onClick={close}>Cancel</button></div>
        </form>
      )}
      {step === 'sure' && (
        <div className="player-number-sure" role="alertdialog" aria-label={`New phone number of ${customer.name}`}>
          <p>Change <b>{customer.name}</b> to <b>{niceUsPhone(digits)}</b>? They log in here with this number from now on, with the same password. Points, history and chats move along. Check it with the player first: a wrong number locks them out.</p>
          <div>
            <button type="button" className="is-main" disabled={busy} onClick={save}>{busy ? 'Changing…' : 'Yes, change it'}</button>
            <button type="button" disabled={busy} onClick={() => setStep('type')}>Back</button>
          </div>
        </div>
      )}
      {error && <p className="player-number-error" role="alert">{error}</p>}
    </div>
  )
}

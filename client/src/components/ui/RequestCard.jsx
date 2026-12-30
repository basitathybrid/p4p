import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { ACCOUNT_NEEDS, needLabels, REQUEST_CARDS } from '../../accountNeeds'
import { trackEvent } from '../../analytics'
import { POPULAR_GAMES } from '../../data/popularGames'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import './RequestCard.css'

const API = config.REST_API.GameAccounts

// The staff's "Request" button beside the message box, with the two forms they can send.
export function RequestCardButton({ onSend, disabled }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (event) => { if (!box.current?.contains(event.target)) setOpen(false) }
    const escape = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape) }
  }, [open])
  return (
    <div className="rq-send" ref={box}>
      <button type="button" className="support-round-button" title="Send a request form" aria-label="Send a request form" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}><Icon name="gamepad" /></button>
      {open && (
        <div className="rq-menu" role="group" aria-label="Request forms">
          <p>Send the player a form</p>
          {Object.entries(REQUEST_CARDS).map(([kind, card]) => (
            <button key={kind} type="button" onClick={() => { setOpen(false); onSend(kind) }}>
              <Icon name={kind === 'lost' ? 'key' : 'plus'} /><span><b>{card.title}</b><small>{card.note}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// What was sent in, and how it stands.
function Answer({ answer, isPlayer }) {
  const states = {
    pending: ['is-waiting', isPlayer ? 'Sent. Our team is on it.' : 'Waiting for a supervisor'],
    completed: ['is-done', isPlayer ? 'Your login is ready!' : 'Done. The player has the login.'],
    rejected: ['is-no', 'Not approved'],
  }
  const [tone, words] = states[answer.status] || states.pending
  return (
    <>
      <p className="rq-game"><b>{answer.game}</b><span>#{answer.code}</span></p>
      <ul className="rq-told">{needLabels(answer.needs).map((label) => <li key={label}><Icon name="check" />{label}</li>)}</ul>
      {answer.note && <p className="rq-quote">“{answer.note}”</p>}
      <p className={`rq-state ${tone}`}>{words}{answer.status === 'rejected' && answer.message ? `: ${answer.message}` : ''}</p>
      {isPlayer && answer.status === 'completed' && <Link className="rq-gold" to="/customer/game-logins">Open My Game Logins</Link>}
    </>
  )
}

function Form({ id, kind, onSent }) {
  const [game, setGame] = useState('')
  const [needs, setNeeds] = useState([REQUEST_CARDS[kind]?.ticked].filter(Boolean))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hasLogins, setHasLogins] = useState(false)

  // Perhaps the login was sent before: then it is one tap away.
  useEffect(() => {
    if (kind !== 'lost') return undefined
    let gone = false
    requestJson(API.Logins, 'customer').then(({ logins }) => { if (!gone) setHasLogins(logins.length > 0) }).catch(() => {})
    return () => { gone = true }
  }, [kind])

  const tick = (need) => { setError(''); setNeeds((now) => (now.includes(need) ? now.filter((item) => item !== need) : [...now, need])) }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!game) { setError('Choose a game first.'); return }
    if (!needs.length) { setError('Tick what you need.'); return }
    if (needs.includes('other') && !note.trim()) { setError('Write what you need.'); return }
    setBusy(true)
    setError('')
    try {
      const { request } = await requestJson(API.ChatForm(id), 'customer', { method: 'POST', body: JSON.stringify({ game, needs, note }) })
      trackEvent('request_game_account')
      onSent({ code: request.code, game: request.game, needs: request.needs, note: request.note, status: request.status, message: null })
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      {hasLogins && <Link className="rq-saved" to="/customer/game-logins"><Icon name="key" /><span>We already sent you a login. Look in <b>My Game Logins</b> first.</span></Link>}
      <fieldset>
        <legend>Which game?</legend>
        <div className="rq-games">
          {POPULAR_GAMES.map(({ id: gameId, name, image }) => (
            <label key={gameId} className={game === name ? 'is-on' : ''}>
              <input type="radio" name={`rq-game-${id}`} value={name} checked={game === name} onChange={() => { setError(''); setGame(name) }} />
              <img src={image} alt="" /><span>{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>What do you need?</legend>
        {ACCOUNT_NEEDS.map((need) => (
          <label key={need.id} className="rq-tick">
            <input type="checkbox" checked={needs.includes(need.id)} onChange={() => tick(need.id)} /><i aria-hidden="true"><Icon name="check" /></i>{need.label}
          </label>
        ))}
        {needs.includes('other') && <textarea rows={2} maxLength={200} value={note} aria-label="What do you need?" placeholder="Tell us in a few words" onChange={(event) => { setError(''); setNote(event.target.value) }} />}
      </fieldset>
      {error && <p className="rq-error" role="alert">{error}</p>}
      <button type="submit" className="rq-gold" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
    </form>
  )
}

// The form as a message in the chat: the player fills it in, the staff see how it stands.
export function RequestCard({ message, isPlayer, onSent }) {
  const { kind, answer } = message.card
  const [sent, setSent] = useState(null)
  const shown = answer || sent
  return (
    <div className="rq-card">
      <h3><Icon name={kind === 'new' ? 'gamepad' : 'key'} />{REQUEST_CARDS[kind]?.title || 'Game account'}</h3>
      {shown ? <Answer answer={shown} isPlayer={isPlayer} />
        : isPlayer ? <Form id={message.id} kind={kind} onSent={(result) => { setSent(result); onSent() }} />
          : <p className="rq-state is-waiting">Waiting for the player to fill it in</p>}
    </div>
  )
}

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { formatSupportWaiting } from '../../supportChat'
import { Icon } from './Icon'
import { Popup } from './Popup'
import './ChatHelp.css'

// Over an open chat, for staff only. A basic user calls a manager; the supervisor who helps
// finishes it with a short incident report, which goes to the master account and the grandmaster.
const NOTE_MAX = 300
const REPORT_MAX = 1000
const REPORT_MIN = 10

const ago = (seconds) => (seconds < 60 ? 'just now' : `${formatSupportWaiting(seconds).replace('Waiting ', '')} ago`)

function Field({ id, label, value, max, rows, placeholder, onChange }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={rows} maxLength={max} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </>
  )
}

export function ChatHelp({ role, help, send, onChanged }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  // Kept while the window is closed, so the chat can be read again in between.
  const [issue, setIssue] = useState('')
  const [actions, setActions] = useState('')
  const isBasic = role === 'basic'

  async function run(work) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
      setOpen(false)
      setNote('')
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
      onChanged()
    }
  }
  const ask = (event) => { event.preventDefault(); run(() => send('ask', { note })) }
  const report = (event) => {
    event.preventDefault()
    if (issue.trim().length < REPORT_MIN) { setError('Write a few words about the problem.'); return }
    if (actions.trim().length < REPORT_MIN) { setError('Write a few words about what you did.'); return }
    run(async () => { await send('report', { issue, actions }); setIssue(''); setActions('') })
  }

  if (!help && !isBasic) return null
  return (
    <>
      {!help ? (
        <div className="mgr-row"><button type="button" className="mgr-ask" onClick={() => { setError(''); setOpen(true) }}><Icon name="headset" />Ask a manager</button></div>
      ) : (
        <section className="mgr-bar" aria-label="Help from a manager">
          <Icon name="headset" />
          <p>
            <b>{isBasic ? 'A manager was called' : `${help.askedBy} needs help`}</b>
            <small>{isBasic && !help.mine ? `By ${help.askedBy}, ` : ''}{ago(help.secondsAgo)}{help.note ? ` · “${help.note}”` : ''}</small>
            {error && !open && <small className="mgr-problem" role="alert">{error}</small>}
          </p>
          {isBasic ? help.mine && <button type="button" className="mgr-plain" disabled={busy} onClick={() => run(() => send('cancel'))}>Not needed</button>
            : <button type="button" className="mgr-gold" onClick={() => { setError(''); setOpen(true) }}>Finish</button>}
        </section>
      )}
      {/* Outside the chat's box, whose button styles are not for windows. */}
      {open && createPortal(isBasic ? !help && (
        <Popup className="sr-popup" labelledBy="mgr-title" onClose={() => setOpen(false)}>
          <h2 id="mgr-title">Ask a manager</h2>
          <form className="sr-form" onSubmit={ask}>
            <Field id="mgr-note" label={<>What do you need? <small>You can leave this empty</small></>} rows={3} max={NOTE_MAX} value={note} placeholder="For example: the player says a deposit is missing" onChange={(value) => { setError(''); setNote(value) }} />
            <small className="sr-hint">Your managers get an alert that opens this chat. The player does not see it.</small>
            {error && <p className="sr-error" role="alert">{error}</p>}
            <div className="sr-actions"><button type="submit" className="sr-gold" disabled={busy}>{busy ? 'Calling…' : 'Call a manager'}</button></div>
          </form>
        </Popup>
      ) : help && (
        <Popup className="sr-popup" labelledBy="mgr-title" onClose={() => setOpen(false)}>
          <h2 id="mgr-title">Incident report</h2>
          <form className="sr-form" onSubmit={report} noValidate>
            <Field id="mgr-issue" label={`What problem did ${help.askedBy} have?`} rows={3} max={REPORT_MAX} value={issue} placeholder="A short description" onChange={(value) => { setError(''); setIssue(value) }} />
            <Field id="mgr-actions" label="What was done?" rows={3} max={REPORT_MAX} value={actions} placeholder="The steps you took to solve it" onChange={(value) => { setError(''); setActions(value) }} />
            <small className="sr-hint">The report goes to the master account, for training.</small>
            {error && <p className="sr-error" role="alert">{error}</p>}
            <div className="sr-actions"><button type="submit" className="sr-gold" disabled={busy}>{busy ? 'Sending…' : 'Send and finish'}</button></div>
          </form>
        </Popup>
      ), document.querySelector('.app-shell') || document.body)}
    </>
  )
}

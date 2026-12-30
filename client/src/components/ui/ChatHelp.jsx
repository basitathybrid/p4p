import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { readDraft, saveDraft } from '../../reportDrafts'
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

export function ChatHelp({ role, help, chat, writer, look, send, onChanged }) {
  const isBasic = role === 'basic'
  const [draft] = useState(() => (isBasic ? null : readDraft(writer, chat)))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  // Kept while the window is closed or another chat is open, until the report is sent.
  const [issue, setIssue] = useState(draft?.issue || '')
  const [actions, setActions] = useState(draft?.actions || '')
  // The call the report is about. It stays when the call ends meanwhile: the one who asked can take it
  // back, or another manager can finish it, and the window must not close on what is being written.
  const [call, setCall] = useState(draft?.call || null)
  const [ended, setEnded] = useState(null)
  if (!isBasic && help && help.id !== call?.id) { setCall({ id: help.id, askedBy: help.askedBy }); setEnded(null) }
  const written = Boolean(issue.trim() || actions.trim())
  const lost = !isBasic && !help && call && (open || written) ? call.id : null
  const takenBack = Boolean(lost) && ended?.status === 'cancelled'
  const finishedBy = lost && ended?.status === 'done' ? ended.finishedBy || 'Another manager' : ''

  useEffect(() => {
    if (!lost) return undefined
    let gone = false
    look(lost).then(({ status, finishedBy: by }) => { if (!gone) setEnded({ status, finishedBy: by }) }).catch(() => {})
    return () => { gone = true }
  }, [look, lost])
  useEffect(() => { if (!isBasic) saveDraft(writer, chat, { call, issue, actions }) }, [actions, call, chat, isBasic, issue, writer])

  // Already reported by someone else: the text is only for copying while the window is open.
  useEffect(() => { if (finishedBy && !open) { setIssue(''); setActions('') } }, [finishedBy, open])

  function forget() { setIssue(''); setActions(''); setError('') }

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
    run(async () => { await send('report', { issue, actions }, call.id); forget() })
  }

  if (!isBasic && !help && !open && !takenBack) return null
  return (
    <>
      {!help ? isBasic ? (
        <div className="mgr-row"><button type="button" className="mgr-ask" onClick={() => { setError(''); setOpen(true) }}><Icon name="headset" />Ask a manager</button></div>
      ) : takenBack && written && (
        <section className="mgr-bar" aria-label="Unsent report">
          <Icon name="headset" />
          <p><b>{call.askedBy} took the call back</b><small>Your report is kept. You can still send it.</small></p>
          <button type="button" className="mgr-gold" onClick={() => { setError(''); setOpen(true) }}>Open</button>
        </section>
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
      ) : call && (
        <Popup className="sr-popup" labelledBy="mgr-title" onClose={() => setOpen(false)}>
          <h2 id="mgr-title">Incident report</h2>
          {(takenBack || finishedBy) && <p className="mgr-ended" role="status">{takenBack
            ? <><b>{call.askedBy} took the call back.</b> You can still finish and send your report.</>
            : <><b>{finishedBy} already finished this call.</b> Your text stays here until you close this window, so you can copy it.</>}</p>}
          <form className="sr-form" onSubmit={report} noValidate>
            <Field id="mgr-issue" label={`What problem did ${call.askedBy} have?`} rows={3} max={REPORT_MAX} value={issue} placeholder="A short description" onChange={(value) => { setError(''); setIssue(value) }} />
            <Field id="mgr-actions" label="What was done?" rows={3} max={REPORT_MAX} value={actions} placeholder="The steps you took to solve it" onChange={(value) => { setError(''); setActions(value) }} />
            <small className="sr-hint">The report goes to the master account, for training.</small>
            {error && !finishedBy && <p className="sr-error" role="alert">{error}</p>}
            {!finishedBy && <div className="sr-actions">
              <button type="submit" className="sr-gold" disabled={busy}>{busy ? 'Sending…' : 'Send and finish'}</button>
              {takenBack && <button type="button" className="sr-plain" disabled={busy} onClick={() => { forget(); setOpen(false) }}>No report needed</button>}
            </div>}
          </form>
        </Popup>
      ), document.querySelector('.app-shell') || document.body)}
    </>
  )
}

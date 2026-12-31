import { onBasicPages } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import config from '../../config'
import { describeEvent, messageFor, showPhone, textLink } from '../../signupProblems'
import { PROBLEMS_CHANGED_EVENT } from '../../waitingNumbers'
import { AppLayout } from '../layout/AppLayout'
import { copyText } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { InternetNumbers } from '../ui/InternetNumbers'
import { StaffTitle } from '../ui/PageTitle'
import { formatDateTime, requestJson } from './GameCredit'
import './SignupProblems.css'

const API = config.REST_API.SignupProblems

function Person({ person, room, onMarked }) {
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const message = messageFor(person, room, window.location.origin)

  const copy = async () => {
    try { await copyText(message); setCopied('Copied') } catch { setCopied('Could not copy') }
    window.setTimeout(() => setCopied(''), 1800)
  }
  const mark = async (contacted) => {
    setBusy(true)
    setError('')
    try {
      await requestJson(API.Contacted, 'supervisor', { method: 'POST', body: JSON.stringify({ phone: person.phone, contacted }) })
      onMarked()
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <article className="sp-person">
      <div className="sp-who">
        <b>{person.name || 'No name'}</b>
        <span>{showPhone(person.phone)}</span>
      </div>
      <div className="sp-events">
        {person.events.map((event) => <div className="sp-event" key={event.kind}><Icon name={event.kind === 'reset' ? 'lock' : event.kind === 'refused' ? 'x' : 'message'} /><span>{describeEvent(event)}<small>{formatDateTime(event.at)}</small></span></div>)}
      </div>
      {person.contacted && <p className="sp-done"><Icon name="check" /> Contacted {formatDateTime(person.contactedAt)}{person.contactedBy ? ` by ${person.contactedBy}` : ''}</p>}
      <div className="sp-buttons">
        <a className="gc-btn" href={textLink(person.phone, message)}><Icon name="message" /> Text</a>
        <a className="gc-btn" href={`tel:+${person.phone}`}><Icon name="phone" /> Call</a>
        <button type="button" className="gc-btn" onClick={copy} aria-live="polite"><Icon name={copied === 'Copied' ? 'check' : 'copy'} /> {copied || 'Copy message'}</button>
        {person.contacted
          ? <button type="button" className="gc-btn" onClick={() => mark(false)} disabled={busy}>{busy ? 'Saving…' : 'Not contacted'}</button>
          : <button type="button" className="gc-btn is-ok" onClick={() => mark(true)} disabled={busy}><Icon name="check" /> {busy ? 'Saving…' : 'Mark contacted'}</button>}
      </div>
      {error && <p className="gc-error" role="alert">{error}</p>}
    </article>
  )
}

function People() {
  const [tab, setTab] = useState('waiting')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await requestJson(API.List, 'supervisor'))
      setError('')
    } catch (problem) {
      setError(problem.message)
    }
  }, [])
  useEffect(() => {
    load()
    const interval = window.setInterval(load, 60000)
    return () => window.clearInterval(interval)
  }, [load])

  const onMarked = () => {
    load()
    window.dispatchEvent(new Event(PROBLEMS_CHANGED_EVENT))
  }
  const people = data?.people.filter((person) => person.contacted === (tab === 'contacted')) || []

  return (
    <>
      <div className="gc-filters" role="tablist">
        {[['waiting', 'To contact'], ['contacted', 'Contacted']].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-on' : ''} onClick={() => setTab(value)}>
            {label}{data ? ` (${data.counts[value]})` : ''}
          </button>
        ))}
      </div>
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {!data && !error && <p className="gc-muted">Loading…</p>}
      {data && !people.length && <p className="gc-muted">{tab === 'waiting' ? 'Nobody needs help right now. 🎉' : 'Nobody here yet.'}</p>}
      {people.length > 0 && <div className="sp-list">{people.map((person) => <Person key={`${person.phone}-${person.contacted}`} person={person} room={data.room} onMarked={onMarked} />)}</div>}
    </>
  )
}

export function SupervisorSignupProblemsPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="waiting">Sign Up Problems</StaffTitle></div>
      <p className="gc-intro">People who could not finish signing up or get into their account. Text or call them, then tap Mark contacted. They leave this list by themselves once they are in.</p>
      <section className="supervisor-audit-panel card-light gc-supervisor"><People /></section>
      {!onBasicPages() && <InternetNumbers />}
    </AppLayout>
  )
}

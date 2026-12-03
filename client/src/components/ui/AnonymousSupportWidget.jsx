import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { Icon } from './Icon'
import { clearAnonymousSupportSession, SESSION_DETAILS_KEY, SESSION_ID_KEY, SESSION_TOKEN_KEY } from '../../anonymousSupportSession'
import { SUPPORT_REFRESH_INTERVAL_MS } from '../../supportChat'
import './AnonymousSupportWidget.css'

const EMPTY_DETAILS = { facebookName: '', currentIssue: '', groupName: '' }

function validDetails(details) {
  return details && ['facebookName', 'currentIssue', 'groupName'].every((key) => typeof details[key] === 'string' && details[key].trim())
}

function readDetails() {
  const saved = sessionStorage.getItem(SESSION_DETAILS_KEY)
  if (!saved) return EMPTY_DETAILS
  try {
    const details = JSON.parse(saved)
    if (validDetails(details)) return details
    console.error('Saved support chat details are invalid.')
  } catch (error) {
    console.error('Unable to read saved support chat details:', error)
  }
  return EMPTY_DETAILS
}

function readSession() {
  return {
    token: sessionStorage.getItem(SESSION_TOKEN_KEY) || '',
    id: sessionStorage.getItem(SESSION_ID_KEY) || '',
  }
}

export default function AnonymousSupportWidget() {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState(readSession)
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('Connecting')
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [details, setDetails] = useState(readDetails)
  const [revision, setRevision] = useState(0)
  const messagesEnd = useRef(null)
  const startController = useRef(null)
  const recoveryAttempted = useRef(false)
  const savedDetailsRecoveryAttempted = useRef(false)
  const detailsRef = useRef(details)
  detailsRef.current = details
  const base = config.REST_API.Support.Base
  const conversationUrl = session.id
    ? `${base}/conversations/${encodeURIComponent(`anon:${session.id}`)}`
    : ''

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${session.token}` },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      const requestError = new Error(body?.message || `Request failed (${response.status}).`)
      requestError.status = response.status
      throw requestError
    }
    return response
  }, [session.token])

  useEffect(() => () => startController.current?.abort(), [])

  const createSession = useCallback(async (trimmed) => {
    if (startController.current) return
    const controller = new AbortController()
    startController.current = controller
    setStarting(true)
    setError('')
    try {
      const response = await fetch(`${base}/anonymous/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trimmed),
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok || !data.token || !data.sessionId) {
        throw new Error(data.message || `Unable to start chat (${response.status}).`)
      }
      if (controller.signal.aborted) return
      sessionStorage.setItem(SESSION_TOKEN_KEY, data.token)
      sessionStorage.setItem(SESSION_ID_KEY, data.sessionId)
      sessionStorage.setItem(SESSION_DETAILS_KEY, JSON.stringify(trimmed))
      setDetails(trimmed)
      setMessages([])
      setConnection('Connecting')
      setSession({ token: data.token, id: data.sessionId })
    } catch (sessionError) {
      if (!controller.signal.aborted) {
        setSession({ token: '', id: '' })
        setError(`Unable to start a new chat: ${sessionError.message}`)
      }
    } finally {
      if (!controller.signal.aborted) setStarting(false)
      if (startController.current === controller) startController.current = null
    }
  }, [base])

  useEffect(() => {
    if (session.token || session.id || savedDetailsRecoveryAttempted.current) return undefined
    const savedDetails = readDetails()
    if (!validDetails(savedDetails)) return undefined

    const timer = setTimeout(() => {
      savedDetailsRecoveryAttempted.current = true
      createSession(savedDetails)
    }, 0)
    return () => clearTimeout(timer)
  }, [createSession, session.id, session.token])

  function startChat(event) {
    event.preventDefault()
    if (starting) return
    const trimmed = Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim()]))
    if (!trimmed.facebookName || !trimmed.currentIssue || !trimmed.groupName) {
      setError('Please complete all fields before starting the chat.')
      return
    }
    recoveryAttempted.current = false
    createSession(trimmed)
  }

  useEffect(() => {
    if (!session.token || !session.id) return undefined

    const controller = new AbortController()
    let reconnectTimer
    async function connect() {
      try {
        setConnection('Connecting')
        const response = await request(`${base}/events`, { signal: controller.signal, cache: 'no-store' })
        if (!response.body) throw new Error('Live updates are unavailable.')
        setConnection('Connected')
        recoveryAttempted.current = false
        setRevision((value) => value + 1)
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read()
          if (done) throw new Error('Connection closed.')
          pending += decoder.decode(value, { stream: true })
          let boundary = pending.indexOf('\n\n')
          while (boundary !== -1) {
            if (pending.slice(0, boundary).includes('event: change')) setRevision((value) => value + 1)
            pending = pending.slice(boundary + 2)
            boundary = pending.indexOf('\n\n')
          }
        }
      } catch (streamError) {
        if (controller.signal.aborted) return
        if (streamError.status === 410 || streamError.status === 401 || streamError.status === 403) {
          savedDetailsRecoveryAttempted.current = true
          setMessages([])
          if (recoveryAttempted.current) {
            clearAnonymousSupportSession()
            setSession({ token: '', id: '' })
            setConnection('Session ended')
            setError('The new chat could not connect. Please try starting it again.')
            return
          }
          recoveryAttempted.current = true
          setConnection('Starting a new chat')
          setError('')
          let savedDetails = readDetails()
          if (!validDetails(savedDetails) && validDetails(detailsRef.current)) savedDetails = detailsRef.current
          if (!validDetails(savedDetails) && streamError.status === 410) {
            try {
              const response = await request(`${base}/anonymous/session/details`, { signal: controller.signal })
              const data = await response.json()
              if (!validDetails(data.details)) throw new Error('Previous chat details are incomplete.')
              savedDetails = data.details
            } catch (detailsError) {
              if (controller.signal.aborted) return
              clearAnonymousSupportSession()
              setSession({ token: '', id: '' })
              setConnection('Session ended')
              setError(detailsError.status === 404
                ? 'Previous chat details are no longer available. Please enter them to start a new chat.'
                : `Unable to retrieve your previous chat details: ${detailsError.message}`)
              return
            }
          }
          clearAnonymousSupportSession()
          if (validDetails(savedDetails)) await createSession(savedDetails)
          else {
            setSession({ token: '', id: '' })
            setConnection('Session ended')
            setError('Previous chat details are no longer available. Please enter them to start a new chat.')
          }
        } else {
          setConnection('Reconnecting')
          reconnectTimer = setTimeout(connect, 3000)
        }
      }
    }
    connect()
    return () => { controller.abort(); clearTimeout(reconnectTimer) }
  }, [base, createSession, request, session.id, session.token])

  useEffect(() => {
    if (!open || !conversationUrl) return undefined
    const timer = setInterval(() => setRevision((value) => value + 1), SUPPORT_REFRESH_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [conversationUrl, open])

  useEffect(() => {
    if (!open || !conversationUrl) return undefined
    const controller = new AbortController()
    request(`${conversationUrl}/messages`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted) {
          setMessages(data.messages)
          setError('')
        }
      })
      .catch((messageError) => {
        if (!controller.signal.aborted) setError(messageError.message)
      })
    return () => controller.abort()
  }, [conversationUrl, open, request, revision])

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function send(event) {
    event.preventDefault()
    const message = text.trim()
    if (!message || sending || !conversationUrl) return
    setSending(true)
    setError('')
    try {
      await request(`${conversationUrl}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      })
      setText('')
      setRevision((value) => value + 1)
    } catch (sendError) {
      setError(sendError.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="anonymous-support">
      {open && (
        <section className="anonymous-support-panel" aria-label="Chat with support">
          <header className="anonymous-support-header">
            <div>
              <strong>Chat With Us</strong>
              <span>{session.token ? `Live updates: ${connection}` : 'Tell us how we can help'}</span>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat">×</button>
          </header>
          {session.token ? <>
          <div className="anonymous-support-messages" aria-live="polite">
            {messages.length === 0 && !error && (
              <p className="anonymous-support-empty">Send us a message and our support team will reply here.</p>
            )}
            {messages.map((message) => (
              <article
                key={message.id}
                className={`anonymous-support-message ${message.senderRole === 'anonymous' ? 'own' : ''}`}
              >
                <strong>{message.senderRole === 'anonymous' ? 'You' : message.senderName}</strong>
                {message.body && <p>{message.body}</p>}
                <time>{new Date(message.createdAt).toLocaleString()}</time>
              </article>
            ))}
            <div ref={messagesEnd} />
          </div>
          {error && <p className="anonymous-support-error" role="alert">{error}</p>}
          <form className="anonymous-support-compose" onSubmit={send}>
            <label className="visually-hidden" htmlFor="anonymous-support-message">Message</label>
            <textarea
              id="anonymous-support-message"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Type your message..."
              maxLength={4000}
              rows={2}
              disabled={connection !== 'Connected'}
            />
            <button type="submit" disabled={connection !== 'Connected' || sending || !text.trim()}>
              {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
          </> : <>
            <form className="anonymous-support-prechat" onSubmit={startChat}>
              <label htmlFor="support-facebook-name">Facebook Name</label>
              <input id="support-facebook-name" value={details.facebookName} onChange={(event) => setDetails({ ...details, facebookName: event.target.value })} maxLength={255} required />
              <label htmlFor="support-current-issue">Current Issue</label>
              <textarea id="support-current-issue" value={details.currentIssue} onChange={(event) => setDetails({ ...details, currentIssue: event.target.value })} maxLength={4000} rows={3} required />
              <label htmlFor="support-group-name">Group Name</label>
              <input id="support-group-name" value={details.groupName} onChange={(event) => setDetails({ ...details, groupName: event.target.value })} maxLength={255} required />
              {error && <p className="anonymous-support-error" role="alert">{error}</p>}
              <button type="submit" disabled={starting}>{starting ? 'Starting...' : 'Start the chat'}</button>
            </form>
          </>}
        </section>
      )}
      <button
        type="button"
        className="anonymous-support-launcher"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? 'Close support chat' : 'Chat with us'}
        aria-expanded={open}
      >
        {open ? <span aria-hidden="true">×</span> : <Icon name="message" />}
      </button>
    </div>
  )
}

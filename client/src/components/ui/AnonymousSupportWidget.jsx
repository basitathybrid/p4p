import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { Icon } from './Icon'
import { clearAnonymousSupportSession, SESSION_DETAILS_KEY, SESSION_ID_KEY, SESSION_TOKEN_KEY } from '../../anonymousSupportSession'
import { getSupportAttachmentError, SUPPORT_MAX_ATTACHMENT_LABEL, SUPPORT_REFRESH_INTERVAL_MS } from '../../supportChat'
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
  const [loadedConversation, setLoadedConversation] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const fileError = getSupportAttachmentError(file)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('Connecting')
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [details, setDetails] = useState(readDetails)
  const [revision, setRevision] = useState(0)
  const [unreadCount, setUnreadCount] = useState(0)
  const [unreadError, setUnreadError] = useState('')
  const messagesEnd = useRef(null)
  const fileInput = useRef(null)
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
      setUnreadCount(0)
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
    if (!conversationUrl) return undefined
    const timer = setInterval(() => setRevision((value) => value + 1), SUPPORT_REFRESH_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [conversationUrl])

  useEffect(() => {
    if (!session.token || !conversationUrl) return undefined
    const controller = new AbortController()
    request(`${base}/unread`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted) {
          setUnreadCount(data.unreadCount)
          setUnreadError('')
        }
      })
      .catch((countError) => { if (!controller.signal.aborted) setUnreadError(countError.message) })
    return () => controller.abort()
  }, [base, conversationUrl, request, revision, session.token])

  useEffect(() => {
    if (!open || !conversationUrl) return undefined
    const controller = new AbortController()
    request(`${conversationUrl}/messages`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted) {
          setMessages(data.messages)
          setLoadedConversation(conversationUrl)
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

  useEffect(() => {
    if (!open || !conversationUrl || loadedConversation !== conversationUrl || !messages.length) return undefined
    const controller = new AbortController()
    const throughId = messages[messages.length - 1].id
    const markRead = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const response = await request(`${conversationUrl}/read`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ throughId }),
          signal: controller.signal,
        })
        const data = await response.json()
        if (data.markedRead && !controller.signal.aborted) {
          const countResponse = await request(`${base}/unread`, { signal: controller.signal })
          const countData = await countResponse.json()
          if (!controller.signal.aborted) {
            setUnreadCount(countData.unreadCount)
            setUnreadError('')
          }
        }
      } catch (readError) {
        if (!controller.signal.aborted) setError(readError.message)
      }
    }
    markRead()
    document.addEventListener('visibilitychange', markRead)
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', markRead)
    }
  }, [base, conversationUrl, loadedConversation, messages, open, request])

  async function send(event) {
    event.preventDefault()
    const message = text.trim()
    if ((!message && !file) || sending || !conversationUrl || fileError) return
    setSending(true)
    setError('')
    try {
      if (message) {
        await request(`${conversationUrl}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        })
        setText('')
      }
      if (file) {
        await request(`${conversationUrl}/attachments`, {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
          },
          body: file,
        })
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      setRevision((value) => value + 1)
    } catch (sendError) {
      setError(sendError.message)
    } finally {
      setSending(false)
    }
  }

  async function download(message) {
    try {
      const response = await request(`${conversationUrl}/attachments/${message.id}`)
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = message.attachmentName
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setError('')
    } catch (downloadError) {
      setError(downloadError.message)
    }
  }

  return (
    <div className={`anonymous-support${open ? ' is-open' : ''}`}>
      {open && (
        <section
          className={`anonymous-support-panel ${session.token ? 'is-chat' : 'is-prechat'}`}
          aria-label="Chat with support"
        >
          <header className="anonymous-support-header">
            <div>
              <img className="anonymous-support-logo" src="/images/p4p-logo.png" alt="" />
              <strong>Chat With Us</strong>
              <span>{session.token ? `Live updates: ${connection}` : 'Please fill in the fields to get connected'}</span>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat">×</button>
          </header>
          {unreadError && <p className="anonymous-support-error" role="status">{unreadError}</p>}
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
                {message.attachmentName && <button type="button" onClick={() => download(message)}>Download {message.attachmentName}</button>}
                <time>{new Date(message.createdAt).toLocaleString()}</time>
              </article>
            ))}
            <div ref={messagesEnd} />
          </div>
          {error && <p className="anonymous-support-error" role="alert">{error}</p>}
          <form className="anonymous-support-compose" onSubmit={send}>
            <div className="anonymous-support-compose-message">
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
              <button type="submit" disabled={connection !== 'Connected' || sending || Boolean(fileError) || (!text.trim() && !file)}>
                {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
            <div className="anonymous-support-compose-attachment">
              <label className="visually-hidden" htmlFor="anonymous-support-file">Attachment (JPEG, PNG, GIF, WebP or PDF, up to {SUPPORT_MAX_ATTACHMENT_LABEL})</label>
              <input
                ref={fileInput}
                id="anonymous-support-file"
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp,application/pdf"
                onChange={(event) => setFile(event.target.files[0] || null)}
                aria-invalid={Boolean(fileError)}
                aria-describedby={fileError ? 'anonymous-support-file-error' : undefined}
                disabled={connection !== 'Connected' || sending}
              />
              {file && <button className="anonymous-support-remove-file" type="button" disabled={sending} onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = '' }}>Remove</button>}
            </div>
            {fileError && <p id="anonymous-support-file-error" className="anonymous-support-error" role="alert">{fileError}</p>}
          </form>
          </> : <>
            <form className="anonymous-support-prechat" onSubmit={startChat}>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><PrechatIcon name="facebook" /></span>
                <div className="anonymous-support-field-body">
                  <label htmlFor="support-facebook-name">Facebook Name <span aria-hidden="true">*</span></label>
                  <input id="support-facebook-name" value={details.facebookName} onChange={(event) => setDetails({ ...details, facebookName: event.target.value })} maxLength={255} placeholder="Enter your Facebook name..." required />
                </div>
              </div>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><PrechatIcon name="issue" /></span>
                <div className="anonymous-support-field-body">
                  <label htmlFor="support-current-issue">Current Issue <span aria-hidden="true">*</span></label>
                  <textarea id="support-current-issue" value={details.currentIssue} onChange={(event) => setDetails({ ...details, currentIssue: event.target.value })} maxLength={4000} rows={3} placeholder="Describe your issue in detail..." required />
                </div>
              </div>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><PrechatIcon name="group" /></span>
                <div className="anonymous-support-field-body">
                  <label htmlFor="support-group-name">Group Name <span aria-hidden="true">*</span></label>
                  <input id="support-group-name" value={details.groupName} onChange={(event) => setDetails({ ...details, groupName: event.target.value })} maxLength={255} placeholder="Enter your group name..." required />
                </div>
              </div>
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
        aria-label={`${open ? 'Close support chat' : 'Chat with us'}${unreadCount > 0 ? `, ${unreadCount} unread messages` : ''}${unreadError ? ', unread count unavailable' : ''}`}
        aria-expanded={open}
      >
        {open ? <span aria-hidden="true">×</span> : <Icon name="message" />}
        {unreadCount > 0 && <span className="anonymous-support-unread" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
    </div>
  )
}

function PrechatIcon({ name }) {
  if (name === 'facebook') {
    return (
      <svg viewBox="0 0 24 24">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="currentColor" />
        <path d="M13.4 20v-6.3h2.2l.4-2.6h-2.6V9.5c0-.8.3-1.3 1.4-1.3H16V5.9a17 17 0 0 0-2-.1c-2.1 0-3.4 1.2-3.4 3.4v1.9H8.4v2.6h2.2V20h2.8Z" fill="#1a0b2b" />
      </svg>
    )
  }
  if (name === 'issue') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5h0a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" />
        <path d="M8 9h8M8 12.2h5.5" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="7.2" r="3" />
      <circle cx="5.6" cy="9" r="2.2" />
      <circle cx="18.4" cy="9" r="2.2" />
      <path d="M6.8 18.5c0-3.1 2.3-5.4 5.2-5.4s5.2 2.3 5.2 5.4Z" />
      <path d="M1.5 18c0-2.4 1.7-4.2 3.9-4.2.8 0 1.4.2 2 .5a7 7 0 0 0-1.6 3.7Z" />
      <path d="M22.5 18c0-2.4-1.7-4.2-3.9-4.2-.8 0-1.4.2-2 .5a7 7 0 0 1 1.6 3.7Z" />
    </svg>
  )
}

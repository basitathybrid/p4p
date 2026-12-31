import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import config from '../../config'
import { Icon } from './Icon'
import { RequestCard } from './RequestCard'
import { ChosenFilePicture, SupportAttachment } from './SupportAttachment'
import { SupportFieldIcon } from './SupportFieldIcon'
import { clearAnonymousSupportSession, SESSION_DETAILS_KEY, SESSION_ID_KEY, SESSION_TOKEN_KEY } from '../../anonymousSupportSession'
import { sendSupportFile, supportSendingText, formatSupportTime, getSupportAttachmentError, SUPPORT_MAX_ATTACHMENT_LABEL, SUPPORT_REFRESH_INTERVAL_MS, supportMessageTime, withSupportMessageTimes } from '../../supportChat'
import { useGrowingBox, useKeyboardFit } from './chatFit'
import './AnonymousSupportWidget.css'
import { linkedRoomCode } from '../../gameRooms'
import { isChatLocked, isOn, useRoomFeatures } from '../../roomFeatures'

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

// Hidden while the platform owner has Support Chat switched off for this game room.
// `label`: a wide button with these words, drawn in `slot`, instead of the round one.
export default function AnonymousSupportWidget({ role = 'anonymous', slot = null, label = '', startOpen = false }) {
  const { features } = useRoomFeatures(role === 'customer' ? 'customer' : undefined)
  // With LiveChat on, its button takes this one's place; signed-in players see ours locked in their menu.
  if (!isOn(features, 'support_chat') || isChatLocked(features)) return null
  return <SupportWidget role={role} slot={slot} label={label} startOpen={startOpen} />
}

function SupportWidget({ role, slot, label, startOpen }) {
  const isCustomer = role === 'customer'
  const [open, setOpen] = useState(startOpen)
  const [session, setSession] = useState(() => isCustomer
    ? { token: localStorage.getItem('p4p_customer_token') || '', id: 'customer' }
    : readSession())
  const [messages, setMessages] = useState([])
  const [loadedConversation, setLoadedConversation] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const fileError = getSupportAttachmentError(file)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('Connecting')
  const [sending, setSending] = useState(false)
  // Why a message was not sent. Kept apart from `error`, which every refresh clears.
  const [sendError, setSendError] = useState('')
  const [sentPercent, setSentPercent] = useState(null)
  const widgetBox = useRef(null)
  const messageBox = useRef(null)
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
  const conversationUrl = isCustomer
    ? `${base}/conversations/me`
    : session.id ? `${base}/conversations/${encodeURIComponent(`anon:${session.id}`)}` : ''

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
        // The chat goes to the game room of the room link the visitor came from.
        body: JSON.stringify({ ...trimmed, roomCode: linkedRoomCode() || undefined }),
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
    if (isCustomer || session.token || session.id || savedDetailsRecoveryAttempted.current) return undefined
    const savedDetails = readDetails()
    if (!validDetails(savedDetails)) return undefined

    const timer = setTimeout(() => {
      savedDetailsRecoveryAttempted.current = true
      createSession(savedDetails)
    }, 0)
    return () => clearTimeout(timer)
  }, [createSession, isCustomer, session.id, session.token])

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
          if (isCustomer) {
            setConnection('Session expired')
            setError('Your customer session has expired. Please sign in again.')
            return
          }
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
  }, [base, createSession, isCustomer, request, session.id, session.token])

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
          setMessages((previous) => withSupportMessageTimes(data.messages, previous))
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

  const scrollToNewest = useCallback(() => {
    const box = messagesEnd.current?.parentElement
    if (box) box.scrollTop = box.scrollHeight
  }, [])
  // Opening the keyboard makes the message list shorter: keep the newest message in view.
  useEffect(() => {
    const box = messagesEnd.current?.parentElement
    if (!open || !box) return undefined
    const watcher = new ResizeObserver(scrollToNewest)
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [open, scrollToNewest, session.token])
  useKeyboardFit(widgetBox, open)
  useGrowingBox(messageBox, text, scrollToNewest, open)
  const loadAttachment = useCallback(async (message) => (
    (await request(`${conversationUrl}/attachments/${message.id}`)).blob()
  ), [conversationUrl, request])
  const videoLink = useCallback(async (message) => (
    config.REST_API.Support.Video((await (await request(`${conversationUrl}/attachments/${message.id}/link`)).json()).token)
  ), [conversationUrl, request])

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
    setSendError('')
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
        setSentPercent(0)
        await sendSupportFile({ url: `${conversationUrl}/attachments`, token: session.token, file, onProgress: setSentPercent })
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      setRevision((value) => value + 1)
    } catch (problem) {
      setSendError(problem.message)
    } finally {
      setSending(false)
      setSentPercent(null)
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

  const launcher = (
    <button
      type="button"
      className={label ? 'game-rooms-submit' : 'anonymous-support-launcher'}
      onClick={() => setOpen((value) => !value)}
      aria-label={`${open ? 'Close support chat' : label || 'Chat with us'}${unreadCount > 0 ? `, ${unreadCount} unread messages` : ''}${unreadError ? ', unread count unavailable' : ''}`}
      aria-expanded={open}
    >
      {label ? <><Icon name="message" /><span>{label}</span></> : open ? <span aria-hidden="true">×</span> : <Icon name="message" />}
      {unreadCount > 0 && <em className={label ? 'waiting-unread' : 'anonymous-support-unread'} aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</em>}
    </button>
  )

  return (
    <div ref={widgetBox} className={`anonymous-support${open ? ' is-open' : ''}`}>
      {open && (
        <section
          className={`anonymous-support-panel ${session.token ? 'is-chat' : 'is-prechat'}`}
          aria-label="Chat with support"
        >
          <header className="anonymous-support-header">
            <div>
              <img className="anonymous-support-logo" src="/images/p4p-logo.png" alt="" />
              <strong>{label || 'Chat With Us'}</strong>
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
                className={`anonymous-support-message ${message.senderRole === (isCustomer ? 'customer' : 'anonymous') ? 'own' : ''}`}
              >
                <header>
                  <strong>{message.senderRole === (isCustomer ? 'customer' : 'anonymous') ? 'You' : message.senderName}</strong>
                  <time dateTime={new Date(supportMessageTime(message)).toISOString()}>{formatSupportTime(new Date(supportMessageTime(message)))}</time>
                </header>
                {isCustomer && message.card
                  ? <RequestCard message={message} isPlayer onSent={() => setRevision((value) => value + 1)} />
                  : message.body && <p>{message.body}</p>}
                {message.attachmentName && <SupportAttachment message={message} load={loadAttachment} videoLink={videoLink} onDownload={download} onResize={scrollToNewest} />}
              </article>
            ))}
            <div ref={messagesEnd} />
          </div>
          {error && <p className="anonymous-support-error" role="alert">{error}</p>}
          <form className="anonymous-support-compose" onSubmit={send}>
            {fileError && <p id="anonymous-support-file-error" className="anonymous-support-error" role="alert">{fileError}</p>}
            {sendError && <p className="anonymous-support-error" role="alert">{sendError}</p>}
            {file && <div className="anonymous-support-file"><ChosenFilePicture file={file} /><span>{file.name}</span>{sentPercent === null ? <button type="button" disabled={sending} onClick={() => { setFile(null); setSendError(''); if (fileInput.current) fileInput.current.value = '' }}>Remove</button> : <span className="support-file-sending" role="status">{supportSendingText(sentPercent)}</span>}{sentPercent !== null && <i style={{ width: `${sentPercent}%` }} />}</div>}
            <input
              ref={fileInput}
              id="anonymous-support-file"
              className="visually-hidden"
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,video/mp4,video/quicktime,video/3gpp,video/3gpp2,video/webm,video/x-m4v,.mp4,.mov,.3gp,.3g2,.webm,.m4v"
              onChange={(event) => { setFile(event.target.files[0] || null); setSendError('') }}
              aria-invalid={Boolean(fileError)}
              aria-describedby={fileError ? 'anonymous-support-file-error' : undefined}
              disabled={connection !== 'Connected' || sending}
            />
            <label htmlFor="anonymous-support-file" className="anonymous-support-round" title={`Attach a photo, video or PDF, up to ${SUPPORT_MAX_ATTACHMENT_LABEL}`}><Icon name="paperclip" /><span className="visually-hidden">Attachment (images, PDF, MP4, MOV, 3GP or WebM, up to {SUPPORT_MAX_ATTACHMENT_LABEL})</span></label>
            <label className="visually-hidden" htmlFor="anonymous-support-message">Message</label>
            <textarea
              id="anonymous-support-message"
              ref={messageBox}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Type a message"
              maxLength={4000}
              rows={1}
              disabled={connection !== 'Connected'}
            />
            <button type="submit" className="anonymous-support-round" title="Send" aria-label={sending ? 'Sending' : 'Send'} disabled={connection !== 'Connected' || sending || Boolean(fileError) || (!text.trim() && !file)}><Icon name="send" /></button>
          </form>
          </> : <>
            <form className="anonymous-support-prechat" onSubmit={startChat}>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><SupportFieldIcon name="facebook" /></span>
                <div className="anonymous-support-field-body">
                  <label htmlFor="support-facebook-name">Facebook Name <span aria-hidden="true">*</span></label>
                  <input id="support-facebook-name" value={details.facebookName} onChange={(event) => setDetails({ ...details, facebookName: event.target.value })} maxLength={255} placeholder="Enter your Facebook name..." required />
                </div>
              </div>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><SupportFieldIcon name="issue" /></span>
                <div className="anonymous-support-field-body">
                  <label htmlFor="support-current-issue">Current Issue <span aria-hidden="true">*</span></label>
                  <textarea id="support-current-issue" value={details.currentIssue} onChange={(event) => setDetails({ ...details, currentIssue: event.target.value })} maxLength={4000} rows={3} placeholder="Describe your issue in detail..." required />
                </div>
              </div>
              <div className="anonymous-support-field">
                <span className="anonymous-support-field-icon" aria-hidden="true"><SupportFieldIcon name="group" /></span>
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
      {!label && launcher}
      {label && slot && createPortal(launcher, slot)}
    </div>
  )
}

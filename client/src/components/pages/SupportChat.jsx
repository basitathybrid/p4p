import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import config from '../../config'
import { formatSupportTime, leaveSupportChat, formatSupportWaiting, getSupportAttachmentError, getSupportSenderName, getSupportWaitLevel, SUPPORT_MAX_ATTACHMENT_LABEL, SUPPORT_REFRESH_INTERVAL_MS, SUPPORT_UNREAD_CHANGED, supportMessageTime, withSupportMessageTimes } from '../../supportChat'
import { useNavigate } from 'react-router-dom'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { SupportAttachment } from '../ui/SupportAttachment'
import { SupportFieldIcon } from '../ui/SupportFieldIcon'
import { SavedRepliesPopup } from '../ui/SavedReplies'
import { fillReply, slashMatches, slashSearch, withReply } from '../../savedReplies'
import './SupportChat.css'
import { trackEvent } from '../../analytics'
import { PageTitle, TilePicture, StaffTitle } from '../ui/PageTitle'

// The server sends ages in seconds (from the database clock); turn them into moments on this device.
function withInboxTimes(rows) {
  const now = Date.now()
  return rows.map((row) => ({
    ...row,
    lastMessageAtMs: row.lastMessageSecondsAgo === null || row.lastMessageSecondsAgo === undefined ? null : now - row.lastMessageSecondsAgo * 1000,
    waitingSinceMs: row.waitingSeconds === null || row.waitingSeconds === undefined ? null : now - row.waitingSeconds * 1000,
  }))
}

// "3 customers waiting · longest 22 min", so the team sees at a glance who needs a reply.
function WaitingSummary({ conversations }) {
  const waits = conversations
    .filter((item) => item.waitingSinceMs !== null && !(item.isAnonymous && !item.isActive))
    .map((item) => (Date.now() - item.waitingSinceMs) / 1000)
  if (!waits.length) return conversations.length ? <p className="support-inbox-summary all-replied" role="status">Everyone has a reply</p> : null
  const longest = Math.max(...waits)
  return (
    <p className={`support-inbox-summary ${getSupportWaitLevel(longest)}`} role="status">
      {waits.length} {waits.length === 1 ? 'customer' : 'customers'} waiting · longest {formatSupportWaiting(longest).replace('Waiting ', '')}
    </p>
  )
}

function isStaffReply(message) {
  return message.senderRole === 'supervisor' || message.senderRole === 'basic'
}

function InboxTimes({ item }) {
  const lastAt = item.lastMessageAtMs === null ? null : new Date(item.lastMessageAtMs)
  const waitingFor = item.waitingSinceMs === null ? null : (Date.now() - item.waitingSinceMs) / 1000
  const visitorLeft = item.isAnonymous && !item.isActive
  let status = null
  if (waitingFor !== null && visitorLeft) status = <span className="support-inbox-wait missed">Not answered · visitor left</span>
  else if (waitingFor !== null) status = <span className={`support-inbox-wait ${getSupportWaitLevel(waitingFor)}`}>{formatSupportWaiting(waitingFor)}</span>
  else if (item.lastSenderRole === 'supervisor' || item.lastSenderRole === 'basic') status = <span className="support-inbox-wait replied">{item.lastAnsweredBy ? `Replied by ${item.lastAnsweredBy}` : 'Replied'}</span>
  return (
    <span className="support-inbox-times">
      {lastAt && <time dateTime={lastAt.toISOString()}>Last message {formatSupportTime(lastAt)}</time>}
      {status}
    </span>
  )
}

export function SupportChatPage({ role }) {
  const isCustomer = role === 'customer'
  // Staff see every staff reply on the team's side, each marked with who answered it.
  const isOwnSide = (message) => (isCustomer ? message.senderRole === 'customer' : isStaffReply(message))
  const navigate = useNavigate()
  // Phones: "Minimize" goes back to where the customer opened the chat from (usually the dashboard).
  const minimize = () => leaveSupportChat(navigate)
  const [phone, setPhone] = useState(isCustomer ? 'me' : '')
  const [conversations, setConversations] = useState([])
  const [inboxMore, setInboxMore] = useState(false)
  const [messages, setMessages] = useState([])
  const [loadedPhone, setLoadedPhone] = useState('')
  const [messageMore, setMessageMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [inboxLoading, setInboxLoading] = useState(!isCustomer)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('Connecting')
  // Each chat keeps its own unsent text, so a reply for one player never ends up in another's chat.
  const [drafts, setDrafts] = useState({})
  const text = drafts[phone] || ''
  const setText = (value) => setDrafts((all) => ({ ...all, [phone]: value }))
  const [file, setFile] = useState(null)
  const fileError = getSupportAttachmentError(file)
  const [sending, setSending] = useState(false)
  const [revision, setRevision] = useState(0)
  const [conversationActive, setConversationActive] = useState(null)
  const [prechatDetails, setPrechatDetails] = useState(null)
  const fileInput = useRef(null)
  const messageBox = useRef(null)
  const openPhone = useRef(phone)
  openPhone.current = phone
  // Staff: the team's saved replies, the window with them, and the "/" list over the message box.
  const [saved, setSaved] = useState({ replies: null, myName: '', gameRoom: '' })
  const [savedOpen, setSavedOpen] = useState(false)
  const [slashAt, setSlashAt] = useState(0)
  const [slashClosed, setSlashClosed] = useState(false)
  const messagesRef = useRef([])
  const messagesBox = useRef(null)
  // Stay pinned to the newest message unless the reader has scrolled up to read older ones.
  const pinnedToBottom = useRef(true)
  const olderAnchor = useRef(null)
  const tokenKey = role === 'customer' ? 'p4p_customer_token' : role === 'supervisor' ? 'p4p_supervisor_token' : 'p4p_basic_token'
  const token = localStorage.getItem(tokenKey)
  const base = config.REST_API.Support.Base
  const conversationUrl = `${base}/conversations/${encodeURIComponent(phone)}`

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      const error = new Error(body?.message || `Request failed (${response.status}).`)
      error.status = response.status
      throw error
    }
    return response
  }, [token])

  const savedApi = useMemo(() => {
    const url = `${base}/saved-replies`
    const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return {
      load: () => request(url).then((response) => response.json()).then(({ replies, myName, gameRoom }) => setSaved({ replies, myName, gameRoom })),
      save: (id, body) => request(id ? `${url}/${id}` : url, json(id ? 'PUT' : 'POST', body)),
      remove: (id) => request(`${url}/${id}`, { method: 'DELETE' }),
      picture: (reply) => request(`${url}/${reply.id}/image`).then((response) => response.blob()),
    }
  }, [base, request])
  // Ready before the first "/"; the window reads them again each time it opens.
  useEffect(() => { if (!isCustomer) savedApi.load().catch(() => {}) }, [isCustomer, savedApi])

  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function connect() {
      try {
        setConnection('Connecting')
        const response = await request(`${base}/events`, { signal: controller.signal, cache: 'no-store' })
        if (!response.body) throw new Error('Streaming is unavailable.')
        setConnection('Connected')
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
            if (pending.slice(0, boundary).includes('event: change')) setRevision((current) => current + 1)
            pending = pending.slice(boundary + 2)
            boundary = pending.indexOf('\n\n')
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          if (error.status === 401 || error.status === 403) {
            setConnection('Session expired - sign in again')
          } else {
            setConnection('Disconnected - reconnecting')
            timer = setTimeout(connect, 3000)
          }
        }
      }
    }
    connect()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [base, request])

  useEffect(() => {
    const timer = setInterval(() => setRevision((value) => value + 1), SUPPORT_REFRESH_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (isCustomer) return undefined
    const controller = new AbortController()
    request(`${base}/conversations`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { setConversations(withInboxTimes(data.conversations)); setInboxMore(data.hasMore); setError('') })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setInboxLoading(false) })
    return () => controller.abort()
  }, [base, isCustomer, request, revision])

  useEffect(() => {
    messagesRef.current = []
    setMessages([])
    setLoadedPhone('')
    setMessageMore(false)
    setConversationActive(null)
    setPrechatDetails(null)
    setLoading(Boolean(phone))
    setFile(null)
    if (fileInput.current) fileInput.current.value = ''
    pinnedToBottom.current = true
  }, [phone])

  const scrollToNewest = useCallback(() => {
    const box = messagesBox.current
    if (box && pinnedToBottom.current) box.scrollTop = box.scrollHeight
  }, [])

  useLayoutEffect(() => {
    const box = messagesBox.current
    if (!box) return
    if (olderAnchor.current) {
      // Older messages were added above: keep the reader on the message they were reading.
      box.scrollTop = box.scrollHeight - olderAnchor.current.fromBottom
      olderAnchor.current = null
      return
    }
    scrollToNewest()
  }, [messages, scrollToNewest])

  function onMessagesScroll() {
    const box = messagesBox.current
    if (box) pinnedToBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
  }

  const loadAttachment = useCallback(async (message) => (
    (await request(`${conversationUrl}/attachments/${message.id}`)).blob()
  ), [conversationUrl, request])

  useEffect(() => {
    if (!phone) return undefined
    const controller = new AbortController()
    async function refresh() {
      const previous = messagesRef.current
      const lastId = previous.length ? previous[previous.length - 1].id : null
      let before = ''
      let fresh = []
      let hasMore = false
      do {
        const data = await (await request(`${conversationUrl}/messages${before ? `?before=${before}` : ''}`, { signal: controller.signal })).json()
        if (!controller.signal.aborted) {
          setConversationActive(data.isActive)
          setPrechatDetails(data.prechatDetails || null)
        }
        fresh = [...withSupportMessageTimes(data.messages, previous), ...fresh]
        hasMore = data.hasMore
        before = data.messages.length ? data.messages[0].id : ''
      } while (lastId && hasMore && before && before > lastId)
      if (controller.signal.aborted) return
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
      const combined = new Map([...previous, ...fresh].filter((item) => supportMessageTime(item) > cutoff).map((item) => [item.id, item]))
      const result = [...combined.values()].sort((a, b) => a.id - b.id)
      messagesRef.current = result
      setMessages(result)
      setLoadedPhone(phone)
      if (!previous.length) setMessageMore(hasMore)
    }
    refresh()
      .then(() => {
        setError('')
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [conversationUrl, phone, request, revision])

  useEffect(() => {
    if (!messages.length) return undefined
    const expiresAt = supportMessageTime(messages[0]) + 30 * 24 * 60 * 60 * 1000
    if (!Number.isFinite(expiresAt)) return undefined
    const timer = setTimeout(() => {
      messagesRef.current = messagesRef.current.filter((item) => supportMessageTime(item) + 30 * 24 * 60 * 60 * 1000 > Date.now())
      setMessages(messagesRef.current)
      setRevision((value) => value + 1)
    }, Math.max(0, Math.min(expiresAt - Date.now(), 2147483647)))
    return () => clearTimeout(timer)
  }, [messages])

  useEffect(() => {
    if (!phone || loadedPhone !== phone || !messages.length) return undefined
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
        if (!controller.signal.aborted) {
          window.dispatchEvent(new Event(SUPPORT_UNREAD_CHANGED))
          if (data.markedRead) setRevision((value) => value + 1)
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      }
    }
    markRead()
    document.addEventListener('visibilitychange', markRead)
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', markRead)
    }
  }, [conversationUrl, loadedPhone, messages, phone, request])

  async function loadMoreInbox() {
    try {
      const data = await (await request(`${base}/conversations?before=${conversations[conversations.length - 1].lastMessageId}`)).json()
      setConversations((old) => [...old, ...withInboxTimes(data.conversations)])
      setInboxMore(data.hasMore)
      setError('')
    } catch (err) { setError(err.message) }
  }

  async function loadOlder() {
    try {
      const data = await (await request(`${conversationUrl}/messages?before=${messages[0].id}`)).json()
      const box = messagesBox.current
      if (box) olderAnchor.current = { fromBottom: box.scrollHeight - box.scrollTop }
      messagesRef.current = [...withSupportMessageTimes(data.messages), ...messagesRef.current]
      setMessages(messagesRef.current)
      setMessageMore(data.hasMore)
      setError('')
    } catch (err) { setError(err.message) }
  }

  async function send(event) {
    event.preventDefault()
    if (sending || fileError || (!text.trim() && !file)) return
    setSending(true)
    setError('')
    pinnedToBottom.current = true
    try {
      if (text.trim()) {
        await request(`${conversationUrl}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) })
        setText('')
      }
      if (file) {
        await request(`${conversationUrl}/attachments`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file })
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      if (isCustomer) trackEvent('chat_message_sent', { with_file: Boolean(file) })
      setRevision((value) => value + 1)
    } catch (err) {
      setError(err.message)
      if (err.status === 409) {
        setConversationActive(false)
        setRevision((value) => value + 1)
      }
    } finally { setSending(false) }
  }

  // Puts a saved reply in the message box, to be read, changed and sent like any other message.
  async function chooseReply(reply) {
    setSavedOpen(false)
    setSlashAt(0)
    setError('')
    const playerName = prechatDetails?.facebookName || (phone.startsWith('anon:') ? '' : selectedConversation?.name) || ''
    setText(withReply(text, fillReply(reply.body, { ...saved, playerName })))
    requestAnimationFrame(() => {
      const box = messageBox.current
      if (!box) return
      box.focus()
      box.setSelectionRange(box.value.length, box.value.length)
      box.scrollTop = box.scrollHeight
    })
    if (!reply.hasImage) return
    if (file) { setError('A file is already attached, so the picture of this saved reply was not added.'); return }
    try {
      const blob = await savedApi.picture(reply)
      if (openPhone.current !== phone) return
      const name = `${reply.title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'picture'}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`
      setFile(Object.assign(new File([blob], name, { type: blob.type }), { fromSavedReply: true }))
    } catch (err) { setError(err.message) }
  }

  const slashTyped = isCustomer || slashClosed ? null : slashSearch(text)
  const slashList = slashTyped === null ? [] : slashMatches(saved.replies || [], slashTyped)
  const slashIndex = Math.min(slashAt, slashList.length - 1)

  function onMessageKey(event) {
    if (slashList.length && !event.nativeEvent.isComposing) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (step) { event.preventDefault(); setSlashAt((slashIndex + step + slashList.length) % slashList.length); return }
      if (event.key === 'Escape') { event.preventDefault(); setSlashClosed(true); return }
      if ((event.key === 'Enter' && !event.shiftKey) || (event.key === 'Tab' && !event.shiftKey)) { event.preventDefault(); chooseReply(slashList[slashIndex]); return }
    }
    sendOnEnter(event)
  }

  function onMessageChange(event) {
    setText(event.target.value)
    setSlashAt(0)
    if (slashSearch(event.target.value) === null) setSlashClosed(false)
  }

  // Enter sends, like other chat apps; Shift+Enter starts a new line. Enter while an
  // input method is still composing a word (for example Urdu or Chinese) is left alone.
  function sendOnEnter(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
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
    } catch (err) { setError(err.message) }
  }

  const selectedConversation = conversations.find((item) => item.phone === phone)
  const repliesOff = !isCustomer && phone.startsWith('anon:') && conversationActive !== true
  const savedButton = !isCustomer && <button type="button" className="support-saved-button" disabled={Boolean(phone) && repliesOff} onClick={() => setSavedOpen(true)}><Icon name="saved-reply" />Saved replies</button>

  return (
    <AppLayout route={role}>
      {isCustomer ? <PageTitle picture="chat" title="Chat With Us" /> : <div className="page-header compact"><StaffTitle picture="chat">Support Chat</StaffTitle></div>}
      <section className={`support-chat card-light${isCustomer ? ' support-chat-customer' : ''}${!isCustomer && phone ? ' support-thread-open' : ''}`}>
        {isCustomer && <div className="support-mobile-bar">
          <button type="button" className="support-minimize" onClick={minimize}><Icon name="chevron-down" /><span>Minimize</span></button>
          <TilePicture name="chat" className="is-row" />
          <div className="support-mobile-title">
            <strong>P4P Support</strong>
            <small className={connection === 'Connected' ? 'online' : ''}>{connection === 'Connected' ? 'Online' : connection}</small>
          </div>
        </div>}
        <p role="status">Live updates: {connection}. Messages and attachments are kept for 30 days.</p>
        {error && <div className="status-banner error" role="alert">{error}</div>}
        <div className="support-chat-layout">
          {!isCustomer && <aside aria-label="Support conversations" className="support-inbox">
            <h2>Conversations</h2>
            {!phone && savedButton}
            <WaitingSummary conversations={conversations} />
            {inboxLoading && <p role="status">Loading conversations...</p>}
            {!inboxLoading && !conversations.length && !error && <p>No conversations yet.</p>}
            <div className="support-conversation-list" role="region" aria-label="Conversation list" tabIndex={0}>
              {conversations.map((item) => <button key={item.phone} type="button" className={phone === item.phone ? 'selected' : ''} onClick={() => setPhone(item.phone)}>{item.name}{Number(item.unreadCount) > 0 && <span className="support-inbox-unread" aria-label={`${item.unreadCount} unread messages`}>{Number(item.unreadCount) > 99 ? '99+' : item.unreadCount}</span>}<small>{item.isAnonymous ? `Anonymous visitor · ${item.isActive ? 'Active' : 'Inactive'}` : item.phone}</small><InboxTimes item={item} /></button>)}
              {inboxMore && <button type="button" onClick={loadMoreInbox}>Load more conversations</button>}
            </div>
          </aside>}
          <div className="support-thread">
            {!phone ? <p>Select a conversation to reply. Customers start conversations.</p> : <>
              {!isCustomer && <div className="support-thread-bar">
                <button type="button" className="support-thread-back" onClick={() => setPhone('')}><Icon name="chevron-left" /><span>Conversations</span></button>
                <div className="support-mobile-title">
                  <strong>{selectedConversation?.name || (phone.startsWith('anon:') ? 'Anonymous visitor' : phone)}</strong>
                  <small>{selectedConversation?.isAnonymous ? `Anonymous visitor · ${selectedConversation.isActive ? 'Active' : 'Inactive'}` : (selectedConversation?.phone || '')}</small>
                </div>
              </div>}
              {prechatDetails && <section className="support-prechat-details" aria-label="Visitor details">
                <h2>Visitor details</h2>
                <dl>
                  <div className="support-detail-card">
                    <span className="support-detail-icon" aria-hidden="true"><SupportFieldIcon name="facebook" /></span>
                    <dt>Facebook Name</dt><dd>{prechatDetails.facebookName}</dd>
                  </div>
                  <div className="support-detail-card">
                    <span className="support-detail-icon" aria-hidden="true"><SupportFieldIcon name="issue" /></span>
                    <dt>Current Issue</dt><dd>{prechatDetails.currentIssue}</dd>
                  </div>
                  <div className="support-detail-card">
                    <span className="support-detail-icon" aria-hidden="true"><SupportFieldIcon name="group" /></span>
                    <dt>Group Name</dt><dd>{prechatDetails.groupName}</dd>
                  </div>
                </dl>
              </section>}
              {loading && <p role="status">Loading messages...</p>}
              {!loading && !messages.length && !error && (isCustomer
                ? <div className="player-empty"><TilePicture name="chat" className="page-title-picture" /><p>No messages yet. Send a message to start the conversation.</p></div>
                : <p>No messages yet. Send a message to start the conversation.</p>)}
              {messageMore && messages.length > 0 && <button type="button" onClick={loadOlder}>Load older messages</button>}
              <div className="support-messages" aria-label="Messages" ref={messagesBox} onScroll={onMessagesScroll}>
                {messages.map((message) => <article key={message.id} className={`support-message ${isOwnSide(message) ? 'own' : ''}`}>
                  <strong>{getSupportSenderName(message, prechatDetails)} ({message.senderRole === 'anonymous' ? 'anonymous visitor' : message.senderRole})</strong>
                  <time dateTime={new Date(supportMessageTime(message)).toISOString()}>{formatSupportTime(new Date(supportMessageTime(message)))}</time>
                  {message.body && <p>{message.body}</p>}
                  {message.attachmentName && <SupportAttachment message={message} load={loadAttachment} onDownload={download} onResize={scrollToNewest} />}
                  {!isCustomer && isStaffReply(message) && (
                    <small className={`support-answered-by${message.answeredByYou ? ' is-you' : ''}`}>
                      {message.answeredByYou ? `Answered by you (${message.senderName})` : `Answered by ${message.senderName}`}
                    </small>
                  )}
                </article>)}
              </div>
              {!isCustomer && phone.startsWith('anon:') && conversationActive === false && <p role="status">This visitor is no longer connected. Replies are disabled.</p>}
              <form className="support-compose" onSubmit={send}>
                <label htmlFor="support-message">Message</label>
                {isCustomer && <label htmlFor="support-file" className="support-attach-button" title="Attach a photo, video or PDF"><Icon name="paperclip" /><span className="support-sr-only">Attach a file</span></label>}
                {savedButton}
                {slashList.length > 0 && !repliesOff && (
                  <ul className="support-slash" id="support-slash" role="listbox" aria-label="Saved replies">
                    {slashList.map((reply, index) => (
                      <li key={reply.id} id={`support-slash-${reply.id}`} role="option" aria-selected={index === slashIndex} ref={index === slashIndex ? (item) => item?.scrollIntoView({ block: 'nearest' }) : undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseReply(reply)}>
                        <span className="sr-name"><b>{reply.title}</b>{reply.shortcut && <em>/{reply.shortcut}</em>}{reply.hasImage && <Icon name="image" />}</span>
                        <span className="sr-text">{reply.body}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <textarea id="support-message" ref={messageBox} value={text} onChange={onMessageChange} onKeyDown={onMessageKey} aria-controls={slashList.length ? 'support-slash' : undefined} aria-activedescendant={slashList.length ? `support-slash-${slashList[slashIndex].id}` : undefined} enterKeyHint="send" maxLength={4000} rows={3} placeholder={isCustomer ? 'Type a message' : 'Type a message, or / for a saved reply'} disabled={repliesOff} />
                <label htmlFor="support-file">Attachment (images, PDF, MP4, MOV, 3GP or WebM, up to {SUPPORT_MAX_ATTACHMENT_LABEL})</label>
                <input ref={fileInput} id="support-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,video/mp4,video/quicktime,video/3gpp,video/3gpp2,video/webm,video/x-m4v,.mp4,.mov,.3gp,.3g2,.webm,.m4v" onChange={(event) => setFile(event.target.files[0] || null)} aria-invalid={Boolean(fileError)} aria-describedby={fileError ? 'support-file-error' : undefined} disabled={repliesOff} />
                {fileError && <div id="support-file-error" className="status-banner error" role="alert">{fileError}</div>}
                {file && <div className={`support-file-chip${file.fromSavedReply ? ' is-saved' : ''}`}>{file.fromSavedReply && <Icon name="image" />}<span className="support-file-name">{file.name}</span><button type="button" disabled={sending} onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = '' }}>Remove attachment</button></div>}
                <button type="submit" disabled={sending || Boolean(fileError) || repliesOff || (!text.trim() && !file)}>{isCustomer && <Icon name="send" className="support-send-icon" />}<span className="support-send-label">{sending ? 'Sending...' : 'Send'}</span></button>
              </form>
            </>}
          </div>
        </div>
      </section>
      {savedOpen && <SavedRepliesPopup replies={saved.replies} api={savedApi} typed={slashSearch(text) === null ? text : ''} onChoose={phone ? chooseReply : undefined} onClose={() => setSavedOpen(false)} />}
    </AppLayout>
  )
}

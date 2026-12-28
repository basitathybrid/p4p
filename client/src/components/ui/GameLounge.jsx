import { initials } from '../../initials'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import config from '../../config'
import { LoungeNicknameBar } from './LoungeNickname'
import { SidewaysBox, SidewaysKeyboard } from './SidewaysKeyboard'

export const LOUNGE_REFRESH_INTERVAL_MS = 3000
const MAX_MESSAGE_LENGTH = 300
const MUTED_STORAGE_KEY = 'p4p_lounge_muted'

function readMuted() {
  try {
    const value = JSON.parse(localStorage.getItem(MUTED_STORAGE_KEY) || '[]')
    return new Set(Array.isArray(value) ? value : [])
  } catch {
    return new Set()
  }
}

function formatTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function GameLounge({ game, visible = true, onNewMessages, onClose, turned = false }) {
  const [messages, setMessages] = useState([])
  const [online, setOnline] = useState(null)
  const [blockedReason, setBlockedReason] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  // On a page we turned sideways the phone's keyboard would face the wrong way: there our own is used.
  const [writing, setWriting] = useState(false)
  const keysOpen = turned && writing && visible && !blockedReason
  const [notice, setNotice] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [confirmReportId, setConfirmReportId] = useState(null)
  const [muted, setMuted] = useState(readMuted)
  const listRef = useRef(null)
  const stickToBottom = useRef(true)
  const loaded = useRef(false)
  const lastId = useRef(0)
  const firstId = useRef(0)
  const visibleRef = useRef(visible)
  const onNewMessagesRef = useRef(onNewMessages)
  const base = `${config.REST_API.Lounge.Games}/${encodeURIComponent(game.slug)}/messages`

  visibleRef.current = visible
  onNewMessagesRef.current = onNewMessages

  const request = useCallback(async (url, options = {}) => {
    const token = localStorage.getItem('p4p_customer_token')
    const response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers, Authorization: `Bearer ${token}` },
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.message || `Request failed (${response.status}).`)
    return data
  }, [])

  const addMessages = useCallback((incoming) => {
    if (!incoming.length) return
    setMessages((current) => {
      const known = new Set(current.map((message) => message.id))
      const fresh = incoming.filter((message) => !known.has(message.id))
      return fresh.length ? [...current, ...fresh].slice(-200) : current
    })
    lastId.current = Math.max(lastId.current, ...incoming.map((message) => message.id))
    if (!firstId.current) firstId.current = Math.min(...incoming.map((message) => message.id))
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer

    async function poll() {
      if (document.hidden && loaded.current) {
        timer = setTimeout(poll, LOUNGE_REFRESH_INTERVAL_MS)
        return
      }
      try {
        const query = loaded.current
          ? `?after=${lastId.current}${firstId.current ? `&since=${firstId.current}` : ''}`
          : ''
        const data = await request(`${base}${query}`)
        if (cancelled) return
        if (loaded.current) {
          const fromOthers = data.messages.filter((message) => !message.own).length
          if (fromOthers) onNewMessagesRef.current?.(fromOthers, visibleRef.current)
        }
        addMessages(data.messages)
        if (data.removedIds.length) {
          const removed = new Set(data.removedIds)
          setMessages((current) => current.filter((message) => !removed.has(message.id)))
        }
        setOnline(data.online)
        setBlockedReason(data.postBlockedReason)
        setLoadError('')
        loaded.current = true
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'Unable to reach the lounge.')
      }
      if (!cancelled) timer = setTimeout(poll, LOUNGE_REFRESH_INTERVAL_MS)
    }

    poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [addMessages, base, request])

  useEffect(() => {
    const list = listRef.current
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight
  }, [messages, muted, visible])

  // The newest message stays in view when the space changes, for example with the keyboard open.
  useEffect(() => {
    const list = listRef.current
    if (!list || !window.ResizeObserver) return undefined
    const observer = new ResizeObserver(() => { if (stickToBottom.current) list.scrollTop = list.scrollHeight })
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  function handleScroll() {
    const list = listRef.current
    if (list) stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 60
  }

  async function sendMessage(event) {
    event?.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const data = await request(base, { method: 'POST', body: JSON.stringify({ body }) })
      stickToBottom.current = true
      addMessages([data.message])
      setText('')
    } catch (error) {
      setNotice({ type: 'error', text: error.message })
    } finally {
      setSending(false)
    }
  }

  async function reportMessage(message) {
    setConfirmReportId(null)
    setSelectedId(null)
    try {
      await request(`${config.REST_API.Lounge.Messages}/${message.id}/report`, { method: 'POST', body: '{}' })
      setNotice({ type: 'success', text: 'Thanks. A supervisor will review this message.' })
    } catch (error) {
      setNotice({ type: 'error', text: error.message })
    }
  }

  function updateMuted(next) {
    setMuted(next)
    localStorage.setItem(MUTED_STORAGE_KEY, JSON.stringify([...next]))
  }

  function muteSender(message) {
    const next = new Set(muted)
    next.add(message.senderKey)
    updateMuted(next)
    setSelectedId(null)
    setNotice({ type: 'success', text: `${message.senderName} is muted. You won't see their messages.` })
  }

  const shown = messages.filter((message) => !muted.has(message.senderKey))
  const mutedHere = new Set(messages.filter((message) => muted.has(message.senderKey)).map((message) => message.senderKey)).size

  return (
    <section className="game-lounge" aria-label={`${game.name} lounge`}>
      <header className="game-lounge-head">
        <div>
          <h2><span className="game-lounge-wide">{game.name} </span>lounge</h2>
          <p><i aria-hidden="true" />{online == null ? 'Connecting…' : `${online} ${online === 1 ? 'player' : 'players'} online`}</p>
        </div>
        {onClose && (
          <button type="button" className="game-lounge-close" onClick={onClose} aria-label="Close lounge">×</button>
        )}
      </header>

      {!blockedReason && <LoungeNicknameBar turned={turned} onOpen={() => setWriting(false)} />}

      <div className="game-lounge-messages" ref={listRef} onScroll={handleScroll} aria-live="polite">
        {loadError && !messages.length && <p className="game-lounge-empty">{loadError}</p>}
        {!loadError && online != null && !shown.length && (
          <p className="game-lounge-empty">No messages yet. Say hi to the other players!</p>
        )}
        {shown.map((message) => {
          const selected = selectedId === message.id
          return (
            <div key={message.id} className={`game-lounge-msg ${message.own ? 'is-own' : ''} ${selected ? 'is-selected' : ''}`}>
              <div className="game-lounge-avatar" aria-hidden="true">{message.own ? 'YOU' : initials(message.senderName)}</div>
              <div className="game-lounge-msg-main">
                <div
                  className="game-lounge-bubble"
                  role={message.own ? undefined : 'button'}
                  tabIndex={message.own ? undefined : 0}
                  aria-label={message.own ? undefined : `Message from ${message.senderName}. Show options.`}
                  onClick={message.own ? undefined : () => { setSelectedId(selected ? null : message.id); setConfirmReportId(null) }}
                  onKeyDown={message.own ? undefined : (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedId(selected ? null : message.id)
                    }
                  }}
                >
                  {!message.own && (
                    <div className="game-lounge-who">
                      {message.senderName}
                      <span className={`game-lounge-tier tier-${String(message.senderTier).toLowerCase()}`}>{message.senderTier}</span>
                    </div>
                  )}
                  {message.body}
                </div>
                <div className="game-lounge-time">{formatTime(message.createdAt)}</div>
                {!message.own && (
                  <div className="game-lounge-actions">
                    {confirmReportId === message.id ? (
                      <>
                        <span>Report this message?</span>
                        <button type="button" className="danger" onClick={() => reportMessage(message)}>Yes, report</button>
                        <button type="button" onClick={() => setConfirmReportId(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => setConfirmReportId(message.id)}>⚑ Report</button>
                        <button type="button" onClick={() => muteSender(message)}>🔇 Mute</button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {mutedHere > 0 && (
        <p className="game-lounge-muted">
          {mutedHere} muted {mutedHere === 1 ? 'player' : 'players'} hidden.{' '}
          <button type="button" onClick={() => updateMuted(new Set())}>Unmute all</button>
        </p>
      )}

      {keysOpen && createPortal(
        <div className="sideways-chat">
          {notice && <p className={`sideways-chat-notice ${notice.type}`} role="status">{notice.text}</p>}
          <div className="sideways-chat-line">
            <SidewaysBox text={text} placeholder="Say something..." label="Message the other players" />
            <button type="button" disabled={sending || !text.trim()} onClick={() => sendMessage()}>SEND</button>
            <button type="button" className="is-hide" aria-label="Hide the keyboard" onClick={() => setWriting(false)}>×</button>
          </div>
          <SidewaysKeyboard chat value={text} maxLength={MAX_MESSAGE_LENGTH} onChange={setText} onDone={sendMessage} onCancel={() => setWriting(false)} />
        </div>,
        document.querySelector('.game-play-page') || document.body,
      )}

      <footer className="game-lounge-compose" hidden={keysOpen}>
        {notice && <p className={`game-lounge-notice ${notice.type}`} role="status">{notice.text}</p>}
        {blockedReason ? (
          <p className="game-lounge-blocked">{blockedReason}</p>
        ) : (
          <form className="game-lounge-form" onSubmit={sendMessage}>
            {turned ? (
              <button type="button" className={`game-lounge-write${text ? ' has-text' : ''}`} onClick={() => setWriting(true)}>{text || 'Say something...'}</button>
            ) : (
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Say something to other players..."
                maxLength={MAX_MESSAGE_LENGTH}
                aria-label="Message the other players"
              />
            )}
            {/* Pressing Send leaves the box active, so the phone's keyboard stays for the next message. */}
            <button type="submit" onMouseDown={(event) => event.preventDefault()} disabled={sending || !text.trim()}>Send</button>
          </form>
        )}
        <p className="game-lounge-rules">Be respectful. Messages can be reported<span className="game-lounge-wide"> to supervisors</span>.</p>
      </footer>
    </section>
  )
}

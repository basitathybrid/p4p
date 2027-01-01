import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import config from '../../config'
import { prepareFeedImage } from '../../feedApi'
import { initials } from '../../initials'
import lionPicture from '../../assets/play4perks-icon.png'
import { useKeyboardFit } from './chatFit'
import { Icon } from './Icon'
import './ChatBox.css'

const MESSAGES = `${config.REST_API.Lounge.Games}/group-chat/messages`
const OPEN_EVERY_MS = 3000
const FOLDED_EVERY_MS = 10000
const MAX_LENGTH = 300
const MUTED_KEY = 'p4p_lounge_muted' // the same list as in the game lounges
const KNOWN_KEY = 'p4p_group_chat_known'

const stored = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const store = (key, value) => { try { localStorage.setItem(key, value) } catch { /* then it is asked again */ } }
function readMuted() {
  try {
    const list = JSON.parse(stored(MUTED_KEY) || '[]')
    return new Set(Array.isArray(list) ? list : [])
  } catch {
    return new Set()
  }
}

async function request(url, { headers, ...options } = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options, headers: { ...headers, Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

// Pictures come with the sign-in, so they are fetched here and kept while the app is open.
const pictures = new Map()
function loadPicture(key, url) {
  if (!pictures.has(key)) {
    const loading = fetch(url, { headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
      .then((response) => { if (!response.ok) throw new Error('No picture'); return response.blob() })
      .then((blob) => URL.createObjectURL(blob))
    loading.catch(() => pictures.delete(key))
    pictures.set(key, loading)
  }
  return pictures.get(key)
}
function usePicture(key, url) {
  const [picture, setPicture] = useState('')
  useEffect(() => {
    if (!key) return undefined
    let here = true
    loadPicture(key, url).then((src) => { if (here) setPicture(src) }).catch(() => {})
    return () => { here = false }
  }, [key, url])
  return key ? picture : ''
}

function Face({ message }) {
  const photo = usePicture(message.photo && `face:${message.photo}`, `${config.REST_API.Lounge.Messages}/${message.id}/photo`)
  return <span className="chat-box-face" aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials(message.senderName)}</span>
}

function Photo({ message, onOpen }) {
  const src = usePicture(`photo:${message.id}`, `${config.REST_API.Lounge.Messages}/${message.id}/image`)
  const { width, height } = message.image
  return (
    <button type="button" className="chat-box-photo" style={{ aspectRatio: width && height ? `${width} / ${height}` : '4 / 3' }}
      aria-label={`Open the photo from ${message.own ? 'you' : message.senderName}`} onClick={(event) => { event.stopPropagation(); if (src) onOpen(src) }}>
      {src && <img src={src} alt="" />}
    </button>
  )
}

const time = (value) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// The players' group chat, in a box over the page they are on (Damian's picture of 2027-01-01).
// "P4P Support" in its top bar opens the private chat with the staff, so logins never come here.
export function ChatBox({ hidden = false, supportUnread = 0, onSupport, onClose }) {
  const [messages, setMessages] = useState([])
  const [ready, setReady] = useState(false)
  const [blocked, setBlocked] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [text, setText] = useState('')
  const [picked, setPicked] = useState(null)
  const [round, setRound] = useState(0) // a fresh file box after each photo
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [asking, setAsking] = useState(false)
  const [muted, setMuted] = useState(readMuted)
  const [size, setSize] = useState('open') // open, folded or full
  const [unread, setUnread] = useState(0)
  const [hello, setHello] = useState(true)
  const [known, setKnown] = useState(() => stored(KNOWN_KEY) === '1')
  const [shownPhoto, setShownPhoto] = useState('')
  const box = useRef(null)
  const list = useRef(null)
  const input = useRef(null)
  const file = useRef(null)
  const atEnd = useRef(true)
  const marks = useRef({ loaded: false, first: 0, last: 0 })
  const folded = size === 'folded'
  useKeyboardFit(box, !folded && !hidden)

  const add = useCallback((incoming) => {
    if (!incoming.length) return
    const ids = incoming.map((message) => message.id)
    marks.current.last = Math.max(marks.current.last, ...ids)
    if (!marks.current.first) marks.current.first = Math.min(...ids)
    setMessages((current) => {
      const have = new Set(current.map((message) => message.id))
      const fresh = incoming.filter((message) => !have.has(message.id))
      return fresh.length ? [...current, ...fresh].slice(-200) : current
    })
  }, [])

  useEffect(() => {
    let here = true
    let timer
    const look = async () => {
      if (!document.hidden) {
        try {
          const { loaded, first, last } = marks.current
          const data = await request(`${MESSAGES}${loaded ? `?after=${last}${first ? `&since=${first}` : ''}` : ''}`)
          if (!here) return
          if (loaded && folded) setUnread((count) => count + data.messages.filter((message) => !message.own).length)
          add(data.messages)
          if (data.removedIds.length) setMessages((current) => current.filter((message) => !data.removedIds.includes(message.id)))
          setBlocked(data.postBlockedReason)
          setLoadError('')
          marks.current.loaded = true
          setReady(true)
        } catch (error) {
          if (here) setLoadError(error.message || 'The chat could not be reached.')
        }
      }
      if (here) timer = setTimeout(look, folded ? FOLDED_EVERY_MS : OPEN_EVERY_MS)
    }
    look()
    return () => { here = false; clearTimeout(timer) }
  }, [add, folded])

  // The newest message stays in view, also when the keyboard takes room.
  const toEnd = useCallback(() => { if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight }, [])
  useLayoutEffect(toEnd, [messages, muted, size, hidden, toEnd])
  useEffect(() => {
    if (!list.current) return undefined
    const observer = new ResizeObserver(toEnd)
    observer.observe(list.current)
    return () => observer.disconnect()
  }, [folded, toEnd])

  // Phones and tablets: the box stands on the bottom menu and its point is over the Chat button.
  useLayoutEffect(() => {
    const place = () => {
      const tab = document.querySelector('.customer-bottom-bar [data-chat-tab]')
      const bar = tab?.closest('.customer-bottom-bar')
      if (!box.current || !bar?.offsetHeight) return
      const { left, width } = tab.getBoundingClientRect()
      box.current.style.setProperty('--bar', `${bar.offsetHeight}px`)
      box.current.style.setProperty('--tab', `${document.documentElement.clientWidth - left - width / 2}px`)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [hidden])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.preview) }, [picked])
  useEffect(() => {
    if (!shownPhoto) return undefined
    const key = (event) => { if (event.key === 'Escape') setShownPhoto('') }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [shownPhoto])

  const send = async (words, photo) => {
    if (sending || (!words && !photo)) return false
    setSending(true)
    try {
      const data = await request(MESSAGES, photo
        ? { method: 'POST', body: photo.blob, headers: { 'Content-Type': photo.type, 'X-Image-Width': String(photo.width), 'X-Image-Height': String(photo.height), 'X-Caption': encodeURIComponent(words) } }
        : { method: 'POST', body: JSON.stringify({ body: words }), headers: { 'Content-Type': 'application/json' } })
      atEnd.current = true
      add([data.message])
      return true
    } catch (error) {
      setNotice({ bad: true, text: error.message })
      return false
    } finally {
      setSending(false)
    }
  }
  const submit = async (event) => {
    event.preventDefault()
    if (await send(text.trim(), picked)) {
      setText('')
      dropPhoto()
    }
  }
  const sayHello = async () => { if (await send('Hello 👋')) setHello(false) }
  const dropPhoto = () => { setPicked(null); setRound((count) => count + 1) }
  const choosePhoto = async (event) => {
    const [photo] = event.target.files
    if (!photo) return
    try {
      const prepared = await prepareFeedImage(photo)
      setPicked({ ...prepared, preview: URL.createObjectURL(prepared.blob) })
      input.current?.focus()
    } catch (error) {
      setNotice({ bad: true, text: error.message })
      setRound((count) => count + 1)
    }
  }

  const choose = (message) => { setAsking(false); setChosen(chosen === message.id ? null : message.id) }
  const report = async (message) => {
    setChosen(null)
    setAsking(false)
    try {
      await request(`${config.REST_API.Lounge.Messages}/${message.id}/report`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })
      setNotice({ text: 'Thanks. The staff will look at this message.' })
    } catch (error) {
      setNotice({ bad: true, text: error.message })
    }
  }
  const keepMuted = (next) => { setMuted(next); store(MUTED_KEY, JSON.stringify([...next])) }
  const mute = (message) => {
    keepMuted(new Set([...muted, message.senderKey]))
    setChosen(null)
    setNotice({ text: `${message.senderName} is muted. You won't see their messages.` })
  }
  const resize = (next) => { setUnread(0); atEnd.current = true; setSize(next) }

  const shown = messages.filter((message) => message.own || !muted.has(message.senderKey))
  const hiddenPlayers = new Set(messages.filter((message) => !message.own && muted.has(message.senderKey)).map((message) => message.senderKey)).size

  return (
    <section ref={box} className={`chat-box is-${size}`} aria-label="P4P Chat" hidden={hidden}>
      <header className="chat-box-head">
        <img className="chat-box-lion" src={lionPicture} alt="" />
        <div className="chat-box-title">
          <h2>P4P Chat{folded && unread > 0 && <em aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</em>}</h2>
          {onSupport
            ? <button type="button" className="chat-box-support" onClick={onSupport} aria-label="P4P Support: write privately to the staff"><i />P4P Support{supportUnread > 0 && <em aria-label={`${supportUnread} new messages`}>{supportUnread > 99 ? '99+' : supportUnread}</em>}</button>
            : <span className="chat-box-support"><i />P4P Support</span>}
        </div>
        <button type="button" className="chat-box-key" aria-label={folded ? 'Open the chat' : 'Minimize the chat'} onClick={() => resize(folded ? 'open' : 'folded')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{folded ? <path d="m6 15 6-6 6 6" /> : <path d="M6 12h12" />}</svg>
        </button>
        <button type="button" className="chat-box-key" aria-label={size === 'full' ? 'Make the chat smaller' : 'Make the chat full screen'} onClick={() => resize(size === 'full' ? 'open' : 'full')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{size === 'full' ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5" />}</svg>
        </button>
        <button type="button" className="chat-box-key" aria-label="Close the chat" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>

      {!folded && (
        <>
          {supportUnread > 0 && onSupport && (
            <button type="button" className="chat-box-reply" onClick={onSupport}>{supportUnread === 1 ? 'New message' : `${supportUnread} new messages`} from P4P Support <Icon name="chevron" /></button>
          )}
          {!known && (
            <p className="chat-box-note">
              Everyone in your game room can read this chat. Never post a login or password here. For private help, tap <b>P4P Support</b> at the top.
              <button type="button" onClick={() => { setKnown(true); store(KNOWN_KEY, '1') }}>Got it</button>
            </p>
          )}
          <div className="chat-box-list" ref={list} aria-live="polite" onScroll={() => { const { scrollHeight, scrollTop, clientHeight } = list.current; atEnd.current = scrollHeight - scrollTop - clientHeight < 60 }}>
            {loadError && !messages.length && <p className="chat-box-empty">{loadError}</p>}
            {ready && !loadError && !shown.length && <p className="chat-box-empty">No messages yet. Be the first to say hello!</p>}
            {shown.map((message) => (
              <div key={message.id} className={`chat-box-msg${message.own ? ' is-own' : ''}`}>
                {!message.own && <Face message={message} />}
                <div className="chat-box-words">
                  <div
                    className={`chat-box-bubble${message.image ? ' has-photo' : ''}`}
                    title={time(message.createdAt)}
                    {...(!message.own && {
                      role: 'button', tabIndex: 0, 'aria-expanded': chosen === message.id, 'aria-label': `${message.senderName}: ${message.body || 'photo'}. Report or mute.`,
                      onClick: () => choose(message),
                      onKeyDown: (event) => { if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); choose(message) } },
                    })}
                  >
                    {!message.own && <strong className={`is-tone-${parseInt(message.senderKey, 16) % 3 || 0}`}>{message.senderName}</strong>}
                    {message.image && <Photo message={message} onOpen={setShownPhoto} />}
                    {message.body && <span>{message.body}</span>}
                  </div>
                  {chosen === message.id && (
                    <div className="chat-box-acts">
                      {asking
                        ? <><span>Report this message?</span><button type="button" className="is-bad" onClick={() => report(message)}>Yes, report</button><button type="button" onClick={() => setAsking(false)}>Cancel</button></>
                        : <><time>{time(message.createdAt)}</time><button type="button" onClick={() => setAsking(true)}>Report</button><button type="button" onClick={() => mute(message)}>Mute</button></>}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {hiddenPlayers > 0 && <p className="chat-box-muted">{hiddenPlayers} muted {hiddenPlayers === 1 ? 'player' : 'players'} hidden. <button type="button" onClick={() => keepMuted(new Set())}>Unmute all</button></p>}
          {notice && <p className={`chat-box-notice${notice.bad ? ' is-bad' : ''}`} role="status">{notice.text}</p>}
          {ready && !blocked && hello && !text && !picked && <div className="chat-box-chips"><button type="button" disabled={sending} onClick={sayHello}>Say hello 👋</button></div>}
          <footer className="chat-box-foot">
            {blocked ? <p className="chat-box-blocked">{blocked}</p> : (
              <form onSubmit={submit}>
                {picked && (
                  <div className="chat-box-picked"><img src={picked.preview} alt="Your photo" /><span>Everyone in the game room will see this photo.</span><button type="button" aria-label="Remove the photo" onClick={dropPhoto}><Icon name="x" /></button></div>
                )}
                <button type="button" className="chat-box-add" aria-label="Add a photo" disabled={sending} onClick={() => file.current?.click()}><Icon name="image" /></button>
                <input key={round} ref={file} type="file" accept="image/*" hidden onChange={choosePhoto} />
                <input ref={input} className="chat-box-text" value={text} onChange={(event) => setText(event.target.value)} maxLength={MAX_LENGTH} placeholder="Message the group..." aria-label="Message the group" autoComplete="off" enterKeyHint="send" />
                {/* Pressing it leaves the box active, so the phone's keyboard stays for the next message. */}
                <button type="submit" className="chat-box-send" aria-label="Send" onMouseDown={(event) => event.preventDefault()} disabled={sending || (!text.trim() && !picked)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 4.4c-.3-.9.6-1.7 1.4-1.3l15 7.8c.9.5.9 1.7 0 2.2l-15 7.8c-.8.4-1.7-.4-1.4-1.3L6.5 13.3 13 12 6.5 10.7z" /></svg>
                </button>
              </form>
            )}
          </footer>
        </>
      )}
      <svg className="chat-box-tip" viewBox="0 0 26 15" aria-hidden="true"><path d="M1 0 13 13 25 0" /></svg>
      {shownPhoto && createPortal(
        <div className="chat-box-view" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setShownPhoto('')}>
          <img src={shownPhoto} alt="" />
          <button type="button" autoFocus aria-label="Close the photo"><Icon name="x" /></button>
        </div>, document.body)}
    </section>
  )
}

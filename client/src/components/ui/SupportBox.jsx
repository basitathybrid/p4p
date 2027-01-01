import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import config from '../../config'
import lionPicture from '../../assets/play4perks-icon.png'
import { trackEvent } from '../../analytics'
import { joinMessages, withMarks } from '../../supportBox'
import { formatSupportTime, getSupportAttachmentError, sendSupportFile, supportSendingText, SUPPORT_UNREAD_CHANGED, withSupportMessageTimes } from '../../supportChat'
import { useGrowingBox } from './chatFit'
import { ChatFrame, SendArrow } from './ChatFrame'
import { Icon } from './Icon'
import { RequestCard } from './RequestCard'
import { ChosenFilePicture, SupportAttachment } from './SupportAttachment'

const CHAT = `${config.REST_API.Support.Base}/conversations/me`
const LOOK_EVERY_MS = 3000
const FILES = 'image/jpeg,image/png,image/gif,image/webp,application/pdf,video/mp4,video/quicktime,video/3gpp,video/3gpp2,video/webm,video/x-m4v,.mp4,.mov,.3gp,.3g2,.webm,.m4v'
const token = () => localStorage.getItem('p4p_customer_token')

// What a player typed and did not send yet stays when the box closes, per sign-in.
const drafts = new Map()

async function request(path, options = {}) {
  const response = await fetch(`${CHAT}${path}`, { cache: 'no-store', ...options, headers: { ...options.headers, Authorization: `Bearer ${token()}` } })
  if (response.ok) return response
  const data = await response.json().catch(() => null)
  throw new Error(data?.message || 'Something went wrong. Please try again.')
}
const post = (path, body) => request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// The player's private chat with the staff of their game room, in the box of Damian's picture.
// Other players never see it.
export function SupportBox({ hidden = false, unread = 0, onClose }) {
  const [messages, setMessages] = useState([])
  const [ready, setReady] = useState(false)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [sendError, setSendError] = useState('')
  const [text, setText] = useState(() => drafts.get(token()) || '')
  const [file, setFile] = useState(null)
  const [round, setRound] = useState(0) // a fresh file box after each file
  const [sending, setSending] = useState(false)
  const [percent, setPercent] = useState(null)
  const [hello, setHello] = useState(true)
  const [size, setSize] = useState('open')
  const list = useRef(null)
  const words = useRef(null)
  const picker = useRef(null)
  const atEnd = useRef(true)
  const lastTop = useRef(0)
  const older = useRef(null)
  const readTo = useRef(0)
  const asked = useRef(0)
  const held = useRef([])
  const folded = size === 'folded'
  const seen = !folded && !hidden
  const fileError = getSupportAttachmentError(file)

  const show = useCallback((fresh) => {
    held.current = joinMessages(held.current, withSupportMessageTimes(fresh, held.current))
    setMessages(held.current)
  }, [])

  const look = useCallback(async () => {
    if (document.hidden) return
    const turn = ++asked.current
    try {
      let data = await (await request('/messages')).json()
      const first = !held.current.length
      const last = held.current.at(-1)?.id || 0
      let fresh = data.messages
      const hasMore = data.hasMore
      // After a long pause more than one page can be new.
      while (!first && data.hasMore && fresh[0].id > last) {
        data = await (await request(`/messages?before=${fresh[0].id}`)).json()
        fresh = [...data.messages, ...fresh]
      }
      if (turn !== asked.current) return
      show(fresh)
      if (first) setMore(hasMore)
      setError('')
      setReady(true)
      const newest = fresh.at(-1)?.id || 0
      if (newest > readTo.current) {
        await post('/read', { throughId: newest })
        readTo.current = newest
        window.dispatchEvent(new Event(SUPPORT_UNREAD_CHANGED))
      }
    } catch (problem) {
      if (turn === asked.current) setError(problem.message)
    }
  }, [show])

  useEffect(() => {
    if (!seen) return undefined
    look()
    const timer = setInterval(look, LOOK_EVERY_MS)
    document.addEventListener('visibilitychange', look)
    return () => { asked.current += 1; clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [look, seen])

  // The newest message stays in view, also when the keyboard takes room or a photo comes in late.
  // A form of the staff that is taller than the box shows its top, to be filled in from there.
  const toEnd = useCallback(() => {
    const box = list.current
    if (!box || !atEnd.current) return
    const form = box.lastElementChild?.querySelector('.rq-card form')
    box.scrollTop = form ? Math.min(box.scrollHeight, box.lastElementChild.offsetTop - box.offsetTop - 8) : box.scrollHeight
  }, [])
  useLayoutEffect(() => {
    if (older.current !== null && list.current) {
      list.current.scrollTop = list.current.scrollHeight - older.current
      older.current = null
    } else toEnd()
  }, [messages, size, hidden, toEnd])
  useEffect(() => {
    if (!list.current) return undefined
    const observer = new ResizeObserver(toEnd)
    observer.observe(list.current)
    return () => observer.disconnect()
  }, [folded, toEnd])
  useGrowingBox(words, text, toEnd, folded)
  useEffect(() => { drafts.set(token(), text) }, [text])

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = list.current
    // Only a move up is the reader's: a photo that just came in makes the list longer.
    if (scrollHeight - scrollTop - clientHeight < 60) atEnd.current = true
    else if (scrollTop < lastTop.current) atEnd.current = false
    lastTop.current = scrollTop
  }

  async function loadOlder() {
    try {
      const data = await (await request(`/messages?before=${messages[0].id}`)).json()
      if (list.current) older.current = list.current.scrollHeight - list.current.scrollTop
      show(data.messages)
      setMore(data.hasMore)
    } catch (problem) { setError(problem.message) }
  }

  const dropFile = () => { setFile(null); setSendError(''); setRound((count) => count + 1) }

  async function send(message, attachment) {
    if (sending || (!message && !attachment)) return
    setSending(true)
    setSendError('')
    atEnd.current = true
    try {
      if (message) {
        await post('/messages', { message })
        setHello(false)
        if (message === text.trim()) setText('')
      }
      if (attachment) {
        setPercent(0)
        await sendSupportFile({ url: `${CHAT}/attachments`, token: token(), file: attachment, onProgress: setPercent })
        setHello(false)
        dropFile()
      }
      trackEvent('chat_message_sent', { with_file: Boolean(attachment) })
      await look()
    } catch (problem) {
      setSendError(problem.message)
    } finally { setSending(false); setPercent(null) }
  }
  const submit = (event) => { event.preventDefault(); if (!fileError) send(text.trim(), file) }
  // Enter sends; Shift+Enter starts a new line. Enter that ends a word of an input method is left alone.
  const onKey = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form.requestSubmit()
  }

  const loadFile = useCallback(async (message) => (await request(`/attachments/${message.id}`)).blob(), [])
  const videoLink = useCallback(async (message) => config.REST_API.Support.Video((await (await request(`/attachments/${message.id}/link`)).json()).token), [])
  async function download(message) {
    try {
      const url = URL.createObjectURL(await loadFile(message))
      const link = Object.assign(document.createElement('a'), { href: url, download: message.attachmentName })
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (problem) { setSendError(problem.message) }
  }
  const resize = (next) => { atEnd.current = true; setSize(next) }

  return (
    <ChatFrame size={size} onSize={resize} onClose={onClose} hidden={hidden} unread={unread} support={<span className="chat-box-support"><i />P4P Support</span>}>
      <div className="chat-box-list" ref={list} aria-live="polite" onScroll={onScroll}>
        {more && messages.length > 0 && <button type="button" className="chat-box-older" onClick={loadOlder}>Older messages</button>}
        {error && !messages.length && <p className="chat-box-empty">{error}</p>}
        {ready && !error && !messages.length && <p className="chat-box-empty">How can we help you? Write to us here.</p>}
        {withMarks(messages).map(({ message, own, pause, named }) => {
          const time = formatSupportTime(new Date(message.createdAtMs))
          return (
            <div key={message.id} className="chat-box-part">
              {pause && <time className="chat-box-time">{time}</time>}
              <div className={`chat-box-msg${own ? ' is-own' : ''}`}>
                {!own && <span className="chat-box-face is-lion" aria-hidden="true">{named && <img src={lionPicture} alt="" />}</span>}
                <div className="chat-box-words">
                  <div className={`chat-box-bubble${message.attachmentName ? ' has-file' : ''}`} title={time}>
                    {!own && named && <strong>{message.senderName}</strong>}
                    {message.card ? <RequestCard message={message} isPlayer onSent={look} /> : message.body && <span>{message.body}</span>}
                    {message.attachmentName && <SupportAttachment message={message} load={loadFile} videoLink={videoLink} onDownload={download} onResize={toEnd} />}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {(sendError || fileError || (error && messages.length > 0)) && <p className="chat-box-notice is-bad" role="alert">{sendError || fileError || error}</p>}
      {ready && hello && !text && !file && <div className="chat-box-chips"><button type="button" disabled={sending} onClick={() => send('Hello 👋')}>Say hello 👋</button></div>}
      <footer className="chat-box-foot">
        <form onSubmit={submit}>
          {file && (
            <div className="chat-box-picked">
              <ChosenFilePicture file={file} />
              <span role="status">{percent === null ? file.name : supportSendingText(percent)}</span>
              {percent === null && <button type="button" aria-label="Remove the file" disabled={sending} onClick={dropFile}><Icon name="x" /></button>}
            </div>
          )}
          <button type="button" className="chat-box-add" aria-label="Add a photo, video or PDF" disabled={sending} onClick={() => picker.current?.click()}><Icon name="image" /></button>
          <input key={round} ref={picker} type="file" accept={FILES} hidden onChange={(event) => { setFile(event.target.files[0] || null); setSendError('') }} />
          <textarea ref={words} className="chat-box-text" rows={1} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKey} maxLength={4000} placeholder="Message support..." aria-label="Message support" enterKeyHint="send" />
          {/* Pressing it leaves the box active, so the phone's keyboard stays for the next message. */}
          <button type="submit" className="chat-box-send" aria-label="Send" onMouseDown={(event) => event.preventDefault()} disabled={sending || Boolean(fileError) || (!text.trim() && !file)}><SendArrow /></button>
        </form>
      </footer>
    </ChatFrame>
  )
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import config from '../../config'
import { sendSupportFile, supportSendingText, formatSupportTime, leaveSupportChat, formatSupportWaiting, getSupportAttachmentError, getSupportSenderName, getSupportWaitLevel, SUPPORT_MAX_ATTACHMENT_LABEL, SUPPORT_REFRESH_INTERVAL_MS, SUPPORT_UNREAD_CHANGED, supportMessageTime, withSupportMessageTimes } from '../../supportChat'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { ChosenFilePicture, SupportAttachment } from '../ui/SupportAttachment'
import { SupportFieldIcon } from '../ui/SupportFieldIcon'
import { StaffPushLine } from '../ui/StaffPush'
import { SavedRepliesPopup } from '../ui/SavedReplies'
import { ChatHelp } from '../ui/ChatHelp'
import { ReplyWarning } from '../ui/ReplyWarning'
import { writerOf } from '../../reportDrafts'
import { RequestCard, RequestCardButton } from '../ui/RequestCard'
import { useGrowingBox, useKeyboardFit } from '../ui/chatFit'
import { EmojiBox, MessageWords } from '../ui/ChatEmojis'
import { inRoom, pickRoom, useStaffRooms } from '../../staffRooms'
import { ChatList, ChatSearchResults, ForwardedList } from '../ui/ChatInbox'
import { RoomTabs } from '../ui/RoomTabs'
import { StaffSearch } from '../ui/StaffSearch'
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
    strikeSinceMs: row.strikeSeconds === null || row.strikeSeconds === undefined ? null : now - row.strikeSeconds * 1000,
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

const NO_CHAT = { phone: '', roomId: null, name: '' }

export function SupportChatPage({ role }) {
  const isCustomer = role === 'customer'
  // Staff see every staff reply on the team's side, each marked with who answered it.
  const isOwnSide = (message) => (isCustomer ? message.senderRole === 'customer' : isStaffReply(message))
  const navigate = useNavigate()
  // Phones: "Minimize" goes back to where the customer opened the chat from (usually the dashboard).
  const minimize = () => leaveSupportChat(navigate)
  // Staff: a chat is one player in one game room.
  const [chat, setChat] = useState(isCustomer ? { ...NO_CHAT, phone: 'me' } : NO_CHAT)
  const { phone, roomId: chatRoomId } = chat
  const chatKey = phone && !isCustomer ? `${chatRoomId}:${phone}` : phone
  const [inbox, setInbox] = useState(null)
  const [messages, setMessages] = useState([])
  const [loadedChat, setLoadedChat] = useState('')
  const [messageMore, setMessageMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('Connecting')
  // Each chat keeps its own unsent text, so a reply for one player never ends up in another's chat.
  const [drafts, setDrafts] = useState({})
  const text = drafts[chatKey] || ''
  const setText = (value) => setDrafts((all) => ({ ...all, [chatKey]: value }))
  const [file, setFile] = useState(null)
  const fileError = getSupportAttachmentError(file)
  const [sending, setSending] = useState(false)
  // Why a message was not sent. Kept apart from `error`, which every refresh clears.
  const [sendError, setSendError] = useState('')
  const [sentPercent, setSentPercent] = useState(null)
  const [revision, setRevision] = useState(0)
  const [conversationActive, setConversationActive] = useState(null)
  const [prechatDetails, setPrechatDetails] = useState(null)
  // Staff: the open call for a manager in this chat.
  const [help, setHelp] = useState(null)
  const fileInput = useRef(null)
  const messageBox = useRef(null)
  const openKey = useRef(chatKey)
  openKey.current = chatKey
  // The message a search found, until it is in view; then the one marked for a moment.
  const target = useRef(null)
  const found = useRef(null)
  const [foundId, setFoundId] = useState(null)
  // Staff: the team's saved replies, the window with them, and the "/" list over the message box.
  const [saved, setSaved] = useState({ replies: null, myName: '', gameRoom: '' })
  const [savedOpen, setSavedOpen] = useState(false)
  const [slashAt, setSlashAt] = useState(0)
  const [slashClosed, setSlashClosed] = useState(false)
  const messagesRef = useRef([])
  const messagesBox = useRef(null)
  const chatBox = useRef(null)
  // Stay pinned to the newest message unless the reader has scrolled up to read older ones.
  const pinnedToBottom = useRef(true)
  const lastTop = useRef(0)
  const olderAnchor = useRef(null)
  const tokenKey = role === 'customer' ? 'p4p_customer_token' : role === 'supervisor' ? 'p4p_supervisor_token' : 'p4p_basic_token'
  const token = localStorage.getItem(tokenKey)
  const base = config.REST_API.Support.Base
  const chatUrl = useCallback((path = '') => inRoom(`${base}/conversations/${encodeURIComponent(phone)}${path}`, chatRoomId), [base, chatRoomId, phone])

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

  // Staff: a short form for the player, about a lost game ID or a new game account.
  const loadRooms = useCallback(() => (isCustomer ? Promise.resolve(null) : request(`${base}/rooms`).then((response) => response.json())), [base, isCustomer, request])
  const staff = useStaffRooms(role, 'chat', loadRooms)
  const { rooms, reload: reloadRooms } = staff
  const room = pickRoom(rooms, staff.asked, staff.ownRoomId)
  const withRoom = room === 'all'
  const chatRoom = rooms.find((item) => item.id === chatRoomId)
  const canSendForms = !isCustomer && !phone.startsWith('anon:') && Boolean(chatRoom?.forms)
  async function sendForm(kind) {
    if (sending) return
    setSending(true)
    setSendError('')
    pinnedToBottom.current = true
    try {
      await request(chatUrl('/request-card'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
      setRevision((value) => value + 1)
    } catch (err) {
      if (openKey.current === chatKey) setSendError(err.message)
    } finally { setSending(false) }
  }

  // Call a manager, take it back, or finish it with the report.
  const helpUrls = { ask: chatUrl('/help'), cancel: chatUrl('/help/cancel') }
  const lookAtCall = useCallback((id) => request(`${base}/help/${id}`).then((response) => response.json()), [base, request])
  const sendHelp = (what, body = {}, callId = null) => request(what === 'report' ? inRoom(`${base}/help/${callId}/report`, chatRoomId) : helpUrls[what], { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  // A manager's alert names the call; it opens that player's chat.
  const [address, setAddress] = useSearchParams()
  const [linkProblem, setLinkProblem] = useState('')
  const calledTo = role === 'supervisor' ? address.get('help') : null
  useEffect(() => {
    if (!calledTo) return undefined
    let gone = false
    setLinkProblem('')
    request(`${base}/help/${encodeURIComponent(calledTo)}`).then((response) => response.json())
      .then(({ conversation, roomId, name }) => { if (!gone) { setChat({ phone: conversation, roomId, name }); setAddress({}, { replace: true }) } })
      .catch((problem) => { if (!gone) setLinkProblem(problem.message) })
    return () => { gone = true }
  }, [base, calledTo, request, setAddress])

  // Each game room has its own saved replies.
  const savedRoom = isCustomer ? null : chatRoomId || (withRoom ? staff.ownRoomId : room) || null
  const savedRoomNow = useRef(savedRoom)
  savedRoomNow.current = savedRoom
  const savedApi = useMemo(() => {
    const url = (path = '') => inRoom(`${base}/saved-replies${path}`, savedRoom)
    const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return {
      load: () => request(url()).then((response) => response.json()).then(({ replies, myName, gameRoom }) => { if (savedRoomNow.current === savedRoom) setSaved({ replies, myName, gameRoom }) }),
      save: (id, body) => request(id ? url(`/${id}`) : url(), json(id ? 'PUT' : 'POST', body)),
      remove: (id) => request(url(`/${id}`), { method: 'DELETE' }),
      picture: (reply) => request(url(`/${reply.id}/image`)).then((response) => response.blob()),
    }
  }, [base, request, savedRoom])
  // Ready before the first "/"; the window reads them again each time it opens.
  useEffect(() => { if (savedRoom) savedApi.load().catch(() => {}) }, [savedApi, savedRoom])

  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function connect() {
      try {
        setConnection('Connecting')
        const response = await request(isCustomer ? `${base}/events` : inRoom(`${base}/events`, 'all'), { signal: controller.signal, cache: 'no-store' })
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
  }, [base, isCustomer, request])

  useEffect(() => {
    const timer = setInterval(() => setRevision((value) => value + 1), SUPPORT_REFRESH_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [])

  const inboxUrl = isCustomer || !room ? null : inRoom(`${base}/conversations`, room)
  useEffect(() => {
    if (!inboxUrl) return undefined
    const controller = new AbortController()
    request(inboxUrl, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => { setInbox({ url: inboxUrl, conversations: withInboxTimes(data.conversations), more: data.hasMore }); setError('') })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [inboxUrl, request, revision])
  // Never the last room's chats under the next room's name.
  const shownInbox = inbox?.url === inboxUrl ? inbox : null
  const conversations = shownInbox?.conversations || []
  useEffect(() => { if (!isCustomer && revision) reloadRooms() }, [isCustomer, reloadRooms, revision])

  // Supervisors: what basic users sent on to a manager, from every game room they help in.
  const [tab, setTab] = useState('chats')
  const [forwarded, setForwarded] = useState(null)
  useEffect(() => {
    if (role !== 'supervisor') return undefined
    const controller = new AbortController()
    request(inRoom(`${base}/help`, 'all'), { signal: controller.signal }).then((response) => response.json()).then(setForwarded)
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [base, request, revision, role])

  // Search in names, Mobile IDs and every message of the chosen room, or of all of them.
  const [search, setSearch] = useState('')
  const [results, setResults] = useState(null)
  const words = search.trim()
  const searching = words.length > 1
  useEffect(() => {
    setResults(null)
    if (!searching || !room) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      request(inRoom(`${base}/search?q=${encodeURIComponent(words)}`, room), { signal: controller.signal })
        .then((response) => response.json())
        .then((data) => {
          const now = Date.now()
          setResults({ ...data, conversations: withInboxTimes(data.conversations), messages: data.messages.map((message) => ({ ...message, atMs: now - message.secondsAgo * 1000 })) })
        })
        .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [base, request, room, searching, words])

  function openChat({ messageId = null, ...next }) {
    target.current = messageId
    found.current = null
    setFoundId(null)
    setChat(next)
    // Already open: look for the message in it.
    if (messageId) setRevision((value) => value + 1)
  }

  useEffect(() => {
    messagesRef.current = []
    setMessages([])
    setLoadedChat('')
    setMessageMore(false)
    setConversationActive(null)
    setPrechatDetails(null)
    setHelp(null)
    setLoading(Boolean(phone))
    setFile(null)
    setSendError('')
    if (fileInput.current) fileInput.current.value = ''
    pinnedToBottom.current = true
  }, [chatKey, phone])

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
    const message = target.current && box.querySelector(`[data-message="${target.current}"]`)
    if (message) {
      found.current = target.current
      target.current = null
      setFoundId(found.current)
      pinnedToBottom.current = false
      box.scrollTop = Math.max(0, message.offsetTop - box.clientHeight / 3)
      lastTop.current = box.scrollTop
      return
    }
    scrollToNewest()
  }, [messages, scrollToNewest])

  // The mark on the found message goes away by itself. Until then a picture that comes in late may not push it out of view.
  useEffect(() => {
    if (!foundId) return undefined
    const timer = setTimeout(() => { found.current = null; setFoundId(null) }, 3500)
    return () => clearTimeout(timer)
  }, [foundId])
  const keepPlace = useCallback(() => {
    const box = messagesBox.current
    const message = found.current && box?.querySelector(`[data-message="${found.current}"]`)
    if (message) box.scrollTop = Math.max(0, message.offsetTop - box.clientHeight / 3)
    else scrollToNewest()
  }, [scrollToNewest])

  // Opening the keyboard or typing more lines makes the message list shorter: keep the newest in view.
  useEffect(() => {
    const box = messagesBox.current
    if (!box) return undefined
    const watcher = new ResizeObserver(scrollToNewest)
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [chatKey, scrollToNewest])
  useKeyboardFit(chatBox, phone)
  useGrowingBox(messageBox, text, scrollToNewest, chatKey)

  function onMessagesScroll() {
    const box = messagesBox.current
    if (!box) return
    // Only a move up is the reader's: a photo that just came in makes the list longer, which
    // must not count as having scrolled away from the newest message.
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) pinnedToBottom.current = true
    else if (box.scrollTop < lastTop.current) pinnedToBottom.current = false
    lastTop.current = box.scrollTop
  }

  const loadAttachment = useCallback(async (message) => (
    (await request(chatUrl(`/attachments/${message.id}`))).blob()
  ), [chatUrl, request])
  const videoLink = useCallback(async (message) => (
    config.REST_API.Support.Video((await (await request(chatUrl(`/attachments/${message.id}/link`))).json()).token)
  ), [chatUrl, request])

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
        const data = await (await request(chatUrl(`/messages${before ? `?before=${before}` : ''}`), { signal: controller.signal })).json()
        if (!controller.signal.aborted) {
          setConversationActive(data.isActive)
          setPrechatDetails(data.prechatDetails || null)
          setHelp(data.help || null)
        }
        fresh = [...withSupportMessageTimes(data.messages, previous), ...fresh]
        hasMore = data.hasMore
        before = data.messages.length ? data.messages[0].id : ''
      } while (hasMore && before && ((lastId && before > lastId) || (target.current && before > target.current)))
      if (controller.signal.aborted) return
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
      const combined = new Map([...previous, ...fresh].filter((item) => supportMessageTime(item) > cutoff).map((item) => [item.id, item]))
      const result = [...combined.values()].sort((a, b) => a.id - b.id)
      messagesRef.current = result
      setMessages(result)
      setLoadedChat(chatKey)
      if (!previous.length || (fresh.length && fresh[0].id < previous[0].id)) setMessageMore(hasMore)
    }
    refresh()
      .then(() => {
        setError('')
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [chatKey, chatUrl, phone, request, revision])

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
    if (!phone || loadedChat !== chatKey || !messages.length) return undefined
    const controller = new AbortController()
    const throughId = messages[messages.length - 1].id
    const markRead = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const response = await request(chatUrl('/read'), {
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
  }, [chatKey, chatUrl, loadedChat, messages, phone, request])

  async function loadMoreInbox() {
    try {
      const data = await (await request(inRoom(`${base}/conversations?before=${conversations[conversations.length - 1].lastMessageId}`, room))).json()
      setInbox((now) => (now?.url === inboxUrl ? { ...now, conversations: [...now.conversations, ...withInboxTimes(data.conversations)], more: data.hasMore } : now))
      setError('')
    } catch (err) { setError(err.message) }
  }

  async function loadOlder() {
    try {
      const data = await (await request(chatUrl(`/messages?before=${messages[0].id}`))).json()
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
    setSendError('')
    pinnedToBottom.current = true
    try {
      if (text.trim()) {
        await request(chatUrl('/messages'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) })
        setText('')
      }
      if (file) {
        setSentPercent(0)
        await sendSupportFile({ url: chatUrl('/attachments'), token, file, onProgress: setSentPercent })
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      if (isCustomer) trackEvent('chat_message_sent', { with_file: Boolean(file) })
      setRevision((value) => value + 1)
    } catch (err) {
      if (openKey.current === chatKey) setSendError(err.message)
      if (err.status === 409) {
        setConversationActive(false)
        setRevision((value) => value + 1)
      }
    } finally { setSending(false); setSentPercent(null) }
  }

  // Puts a saved reply in the message box, to be read, changed and sent like any other message.
  async function chooseReply(reply) {
    setSavedOpen(false)
    setSlashAt(0)
    setError('')
    const playerName = prechatDetails?.facebookName || (phone.startsWith('anon:') ? '' : selectedConversation?.name || chat.name) || ''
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
      if (openKey.current !== chatKey) return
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
      const response = await request(chatUrl(`/attachments/${message.id}`))
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = message.attachmentName
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setError('')
    } catch (err) { setError(err.message) }
  }

  const unread = withRoom ? rooms.reduce((sum, item) => sum + item.count, 0) : rooms.find((item) => item.id === room)?.count || 0
  const selectedConversation = conversations.find((item) => item.phone === phone && item.roomId === chatRoomId)
  const repliesOff = !isCustomer && phone.startsWith('anon:') && conversationActive !== true
  // One name and time over messages that one person sent in the same minute.
  const shown = messages.map((message, index) => {
    const time = formatSupportTime(new Date(supportMessageTime(message)))
    const before = messages[index - 1]
    const follows = Boolean(before) && before.senderRole === message.senderRole && before.senderName === message.senderName
      && formatSupportTime(new Date(supportMessageTime(before))) === time
    return { message, time, follows }
  })
  const senderLabel = (message) => {
    if (isCustomer && isOwnSide(message)) return 'You'
    const name = getSupportSenderName(message, prechatDetails)
    if (isCustomer || !isStaffReply(message)) return name
    // Players read the game room's name only; staff also see who answered.
    const writer = message.answeredByYou ? 'You' : name
    return message.roomName ? `${message.roomName} (${writer})` : writer
  }

  // In an open chat it stands under the player's name: on phones that chat fills the whole screen.
  const replyWarning = role === 'basic' && <ReplyWarning conversations={conversations} chat={chat} onOpen={openChat} />

  return (
    <AppLayout route={role}>
      {role === 'basic' && !phone && <StaffPushLine role="basic" />}
      {isCustomer ? <PageTitle picture="chat" title="Chat With Us" /> : <div className="page-header compact staff-title-header has-role"><StaffTitle picture="chat">Messages</StaffTitle>{staff.title && <span className="staff-role-pill">{staff.title}</span>}</div>}
      <section ref={chatBox} className={`support-chat card-light${isCustomer ? ' support-chat-customer' : ''}${!isCustomer && phone ? ' support-thread-open' : ''}`}>
        {isCustomer && <div className="support-mobile-bar">
          <button type="button" className="support-minimize" onClick={minimize}><Icon name="chevron-down" /><span>Minimize</span></button>
          <TilePicture name="chat" className="is-row" />
          <div className="support-mobile-title">
            <strong>P4P Support</strong>
            <small className={connection === 'Connected' ? 'online' : ''}>{connection === 'Connected' ? 'Online' : connection}</small>
          </div>
        </div>}
        {isCustomer && <p role="status">Live updates: {connection}. Messages and attachments are kept for 30 days.</p>}
        {role === 'supervisor' && <div className="support-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'chats'} onClick={() => setTab('chats')}>Chats</button>
          <button type="button" role="tab" aria-selected={tab === 'forwarded'} onClick={() => setTab('forwarded')}>Forwarded{forwarded?.total > 0 && <b>{forwarded.total}</b>}</button>
        </div>}
        {!isCustomer && tab === 'chats' && <RoomTabs rooms={rooms} value={room} onChoose={staff.choose} total={(count) => `${count} unread ${count === 1 ? 'chat' : 'chats'}`} hint="Room badges show unread conversations" />}
        {(error || staff.error) && <div className="status-banner error" role="alert">{error || staff.error}</div>}
        {linkProblem && !phone && <div className="status-banner error" role="alert">{linkProblem}</div>}
        {!phone && replyWarning}
        <div className="support-chat-layout">
          {!isCustomer && <aside aria-label="Support conversations" className="support-inbox">
            {tab === 'forwarded' ? <>
              <p className="support-inbox-note">What your VAs sent on to a manager, by gameroom.</p>
              <div className="support-conversation-list" role="region" aria-label="Forwarded messages" tabIndex={0}><ForwardedList forwarded={forwarded} chat={chat} onOpen={openChat} /></div>
            </> : <>
              <div className="support-inbox-head">
                <h2>{withRoom ? 'All rooms' : rooms.find((item) => item.id === room)?.name || 'Conversations'}</h2>
                {staff.ready && <span className="room-tabs-total">{unread} unread {unread === 1 ? 'conversation' : 'conversations'}</span>}
              </div>
              <div className="support-inbox-tools">
                <StaffSearch value={search} onChange={setSearch} label="Search name, ID or message" />
                <button type="button" className="support-round-button" title="Saved replies" aria-label="Saved replies" onClick={() => setSavedOpen(true)}><Icon name="saved-reply" /></button>
              </div>
              {!searching && <WaitingSummary conversations={conversations} />}
              {!searching && !shownInbox && !error && !staff.error && <p role="status">Loading conversations...</p>}
              {!searching && shownInbox && !conversations.length && <p>No conversations yet.</p>}
              <div className="support-conversation-list" role="region" aria-label={searching ? 'Search results' : 'Conversation list'} tabIndex={0}>
                {searching ? <ChatSearchResults found={results} words={words} chat={chat} withRoom={withRoom} onOpen={openChat} /> : <>
                  <ChatList conversations={conversations} chat={chat} withRoom={withRoom} onOpen={openChat} />
                  {shownInbox?.more && <button type="button" onClick={loadMoreInbox}>Load more conversations</button>}
                </>}
              </div>
            </>}
          </aside>}
          <div className="support-thread">
            {!phone ? <p>Select a conversation to reply. Customers start conversations.</p> : <>
              {!isCustomer && <div className="support-thread-bar">
                <button type="button" className="support-thread-back" onClick={() => setChat(NO_CHAT)}><Icon name="chevron-left" /><span className="support-sr-only">Conversations</span></button>
                <div className="support-mobile-title">
                  <strong>{selectedConversation?.name || chat.name || (phone.startsWith('anon:') ? 'Anonymous visitor' : phone)}</strong>
                  <small>{[
                    rooms.length > 1 && chatRoom?.name,
                    phone.startsWith('anon:') ? `Anonymous visitor${conversationActive === null ? '' : conversationActive ? ' · Active' : ' · Inactive'}` : phone,
                    selectedConversation?.mobileId && `Mobile ID ${selectedConversation.mobileId}`,
                    selectedConversation?.isWaiting && 'Waiting for approval',
                  ].filter(Boolean).join(' · ')}</small>
                </div>
              </div>}
              {replyWarning}
              {!isCustomer && loadedChat === chatKey && <ChatHelp key={chatKey} role={role} help={help} chat={chatKey} writer={writerOf(token)} look={lookAtCall} send={sendHelp} onChanged={() => setRevision((value) => value + 1)} />}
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
                {shown.map(({ message, time, follows }) => <article key={message.id} data-message={message.id} className={`support-message ${isOwnSide(message) ? 'own' : ''}${follows ? ' follows' : ''}${foundId === message.id ? ' is-found' : ''}`}>
                  <header className={follows ? 'support-sr-only' : undefined}>
                    <strong className={message.answeredByYou ? 'is-you' : undefined}>{senderLabel(message)}</strong>
                    <time dateTime={new Date(supportMessageTime(message)).toISOString()}>{time}</time>
                  </header>
                  {message.card ? <RequestCard message={message} isPlayer={isCustomer} onSent={() => setRevision((value) => value + 1)} /> : message.body && <MessageWords as="p" body={message.body} />}
                  {message.attachmentName && <SupportAttachment message={message} load={loadAttachment} videoLink={videoLink} onDownload={download} onResize={keepPlace} />}
                </article>)}
              </div>
              {!isCustomer && phone.startsWith('anon:') && conversationActive === false && <p role="status">This visitor is no longer connected. Replies are disabled.</p>}
              {/* The players of several game rooms can stand in one list: this says for which one the answer goes out. */}
              {!isCustomer && chatRoom && !repliesOff && <p className="support-replying"><Icon name="crown" /><span>You’re replying as <b>{chatRoom.name}</b></span></p>}
              <form className="support-compose" onSubmit={send}>
                <label htmlFor="support-message" className="support-sr-only">Message</label>
                <input ref={fileInput} id="support-file" className="support-sr-only" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,video/mp4,video/quicktime,video/3gpp,video/3gpp2,video/webm,video/x-m4v,.mp4,.mov,.3gp,.3g2,.webm,.m4v" onChange={(event) => { setFile(event.target.files[0] || null); setSendError('') }} aria-invalid={Boolean(fileError)} aria-describedby={fileError ? 'support-file-error' : undefined} disabled={repliesOff || sending} />
                <label htmlFor="support-file" className="support-round-button support-attach-button" title={`Attach a photo, video or PDF, up to ${SUPPORT_MAX_ATTACHMENT_LABEL}`}><Icon name="paperclip" /><span className="support-sr-only">Attachment (images, PDF, MP4, MOV, 3GP or WebM, up to {SUPPORT_MAX_ATTACHMENT_LABEL})</span></label>
                {!isCustomer && <button type="button" className="support-round-button" title="Saved replies" aria-label="Saved replies" disabled={repliesOff} onClick={() => setSavedOpen(true)}><Icon name="saved-reply" /></button>}
                {canSendForms && <RequestCardButton key={chatKey} onSend={sendForm} disabled={repliesOff || sending} />}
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
                <EmojiBox box={messageBox} text={text} onText={setText} disabled={repliesOff}>
                  <textarea id="support-message" ref={messageBox} value={text} onChange={onMessageChange} onKeyDown={onMessageKey} aria-controls={slashList.length ? 'support-slash' : undefined} aria-activedescendant={slashList.length ? `support-slash-${slashList[slashIndex].id}` : undefined} enterKeyHint="send" maxLength={4000} rows={1} placeholder={isCustomer ? 'Type a message' : 'Message or /'} title={isCustomer ? undefined : 'Type / for a saved reply'} disabled={repliesOff} />
                </EmojiBox>
                {fileError && <div id="support-file-error" className="status-banner error" role="alert">{fileError}</div>}
                {sendError && <div className="status-banner error" role="alert">{sendError}</div>}
                {file && <div className="support-file-chip"><ChosenFilePicture file={file} /><span className="support-file-name">{file.name}</span>{sentPercent === null ? <button type="button" disabled={sending} onClick={() => { setFile(null); setSendError(''); if (fileInput.current) fileInput.current.value = '' }}>Remove</button> : <span className="support-file-sending" role="status">{supportSendingText(sentPercent)}</span>}{sentPercent !== null && <i style={{ width: `${sentPercent}%` }} />}</div>}
                <button type="submit" className="support-round-button" title="Send" aria-label={sending ? 'Sending' : 'Send'} disabled={sending || Boolean(fileError) || repliesOff || (!text.trim() && !file)}><Icon name="send" /></button>
              </form>
            </>}
          </div>
        </div>
        {!isCustomer && <p className="support-foot" role="status">One conversation per client, per gameroom. Kept for 30 days. Live updates: {connection}.</p>}
      </section>
      {savedOpen && <SavedRepliesPopup replies={saved.replies} api={savedApi} typed={slashSearch(text) === null ? text : ''} onChoose={phone ? chooseReply : undefined} onClose={() => setSavedOpen(false)} />}
    </AppLayout>
  )
}

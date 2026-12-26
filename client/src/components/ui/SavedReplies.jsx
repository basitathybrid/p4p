import { useEffect, useId, useRef, useState } from 'react'
import { prepareFeedImage } from '../../feedApi'
import { LIMITS, TOKENS, searchReplies } from '../../savedReplies'
import { Icon } from './Icon'
import { Popup } from './Popup'
import './SavedReplies.css'

// The staff's saved replies: a list to choose from, and the form to write one.
// api: { load(), save(id, body), remove(id), picture(reply) }. Without `onChoose` (no chat open)
// choosing one opens it for editing. `typed` is what is in the message box, to start a new one with.

const readFile = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1])
  reader.onerror = () => reject(new Error('The picture could not be read. Try another one.'))
  reader.readAsDataURL(blob)
})

function ReplyForm({ reply, typed, api, onDone, onCancel }) {
  const id = useId()
  const [draft, setDraft] = useState({ title: reply?.title || '', shortcut: reply?.shortcut || '', body: reply?.body || typed })
  // undefined: as it was; null: none; { type, data, url }: a new one.
  const [image, setImage] = useState(undefined)
  const [shownUrl, setShownUrl] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const message = useRef(null)
  const picker = useRef(null)
  const change = (changes) => { setError(''); setDraft((current) => ({ ...current, ...changes })) }

  useEffect(() => {
    if (!reply?.hasImage) return undefined
    let url = ''
    let alive = true
    api.picture(reply).then((blob) => { if (alive) { url = URL.createObjectURL(blob); setShownUrl(url) } }).catch(() => {})
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [api, reply])

  function addToken(token) {
    const box = message.current
    const [start, end] = [box.selectionStart, box.selectionEnd]
    const body = `${draft.body.slice(0, start)}${token}${draft.body.slice(end)}`
    if (body.length > LIMITS.body) return
    change({ body })
    requestAnimationFrame(() => { box.focus(); box.setSelectionRange(start + token.length, start + token.length) })
  }

  async function choosePicture(file) {
    if (!file) return
    setError('')
    setBusy('picture')
    try {
      const { blob, type } = await prepareFeedImage(file)
      const data = await readFile(blob)
      setImage({ type, data, url: `data:${type};base64,${data}` })
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy('')
    }
  }

  async function run(kind, work) {
    if (busy) return
    setBusy(kind)
    setError('')
    try {
      await work()
      await onDone()
    } catch (problem) {
      setError(problem.message)
      setBusy('')
    }
  }

  function save(event) {
    event.preventDefault()
    if (!draft.title.trim() || !draft.body.trim()) { setError('Fill in a name and a message.'); return }
    run('save', () => api.save(reply?.id, { ...draft, ...(image === undefined ? {} : { image: image && { type: image.type, data: image.data } }) }))
  }

  const picture = image === undefined ? shownUrl : image?.url
  return (
    <form className="sr-form" onSubmit={save} noValidate>
      <label htmlFor={`${id}-title`}>Name</label>
      <input id={`${id}-title`} value={draft.title} maxLength={LIMITS.title} placeholder="Example: How to pay" onChange={(event) => change({ title: event.target.value })} />
      <label htmlFor={`${id}-body`}>Message</label>
      <textarea id={`${id}-body`} ref={message} rows={5} value={draft.body} maxLength={LIMITS.body} placeholder="Hi {first name}! Thank you for your message…" onChange={(event) => change({ body: event.target.value })} />
      <div className="sr-tokens" role="group" aria-label="Add to the message">
        {TOKENS.map(({ token, label }) => <button key={token} type="button" onClick={() => addToken(token)}><Icon name="plus" />{label}</button>)}
      </div>
      <label htmlFor={`${id}-shortcut`}>Shortcut <small>(if you want one)</small></label>
      <span className="sr-shortcut"><span aria-hidden="true">/</span><input id={`${id}-shortcut`} value={draft.shortcut} maxLength={LIMITS.shortcut} placeholder="pay" autoCapitalize="none" autoComplete="off" spellCheck="false" onChange={(event) => change({ shortcut: event.target.value.replace(/[\s/]/g, '') })} /></span>
      <small className="sr-hint">Type /{draft.shortcut || 'pay'} in the chat to find it fast.</small>
      <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => { choosePicture(event.target.files[0]); event.target.value = '' }} />
      {picture
        ? <div className="sr-picture"><img src={picture} alt="The picture sent with this reply" /><button type="button" onClick={() => setImage(null)}>Remove picture</button></div>
        : <button type="button" className="sr-plain" disabled={Boolean(busy)} onClick={() => picker.current.click()}><Icon name="image" />{busy === 'picture' ? 'Adding…' : 'Add a picture'}</button>}
      {error && <p className="sr-error" role="alert">{error}</p>}
      <div className="sr-actions">
        <button type="submit" className="sr-gold" disabled={Boolean(busy)}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
        <button type="button" className="sr-plain" disabled={Boolean(busy)} onClick={onCancel}>Cancel</button>
        {reply && !deleting && <button type="button" className="sr-plain is-delete" disabled={Boolean(busy)} onClick={() => setDeleting(true)}><Icon name="trash" />Delete</button>}
      </div>
      {deleting && (
        <div className="sr-confirm" role="alert">
          <p>Delete “{reply.title}” for the whole team?</p>
          <div className="sr-actions">
            <button type="button" className="sr-danger" disabled={Boolean(busy)} onClick={() => run('delete', () => api.remove(reply.id))}>{busy === 'delete' ? 'Deleting…' : 'Yes, delete'}</button>
            <button type="button" className="sr-plain" disabled={Boolean(busy)} onClick={() => setDeleting(false)}>Keep it</button>
          </div>
        </div>
      )}
    </form>
  )
}

export function SavedRepliesPopup({ replies, api, typed = '', onChoose, onClose }) {
  const [editing, setEditing] = useState(null) // a reply, 'new', or null for the list
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const searchBox = useRef(null)
  const load = () => api.load().then(() => setError(''))

  useEffect(() => {
    load().catch((problem) => setError(problem.message))
    // Not on phones and tablets, where it would open the keyboard over the list.
    const timer = setTimeout(() => { if (window.matchMedia('(hover: hover)').matches) searchBox.current?.focus() }, 0)
    return () => clearTimeout(timer)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const back = () => setEditing(null)
  const shown = searchReplies(replies || [], search)
  return (
    <Popup className="sr-popup" labelledBy="saved-replies-title" onClose={onClose}>
      <h2 id="saved-replies-title">{editing === 'new' ? 'New saved reply' : editing ? 'Edit saved reply' : 'Saved replies'}</h2>
      {editing ? (
        <ReplyForm reply={editing === 'new' ? null : editing} typed={editing === 'new' ? typed : ''} api={api} onDone={async () => { await load().catch(() => {}); back() }} onCancel={back} />
      ) : (
        <>
          <div className="sr-top">
            <span className="sr-search"><Icon name="search" /><input ref={searchBox} type="search" aria-label="Search saved replies" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></span>
            <button type="button" className="sr-gold" onClick={() => setEditing('new')}><Icon name="plus" />New</button>
          </div>
          {error && <p className="sr-error" role="alert">{error}</p>}
          {!replies && !error && <p className="sr-note">Loading…</p>}
          {replies && !shown.length && <p className="sr-note">{replies.length ? 'Nothing found.' : 'No saved replies yet. Press New to write the first one. The whole team can use it.'}</p>}
          <ul className="sr-list">
            {shown.map((reply) => (
              <li key={reply.id}>
                <button type="button" className="sr-choose" onClick={() => (onChoose ? onChoose(reply) : setEditing(reply))}>
                  <span className="sr-name"><b>{reply.title}</b>{reply.shortcut && <em>/{reply.shortcut}</em>}{reply.hasImage && <Icon name="image" />}</span>
                  <span className="sr-text">{reply.body}</span>
                </button>
                <button type="button" className="sr-edit" aria-label={`Edit ${reply.title}`} title="Edit" onClick={() => setEditing(reply)}><Icon name="edit" /></button>
              </li>
            ))}
          </ul>
          {shown.length > 0 && <p className="sr-note">{onChoose ? 'Choose one to put it in the message box. You can change it before you send it.' : 'Choose one to change it. Open a chat to send one.'}</p>}
        </>
      )}
    </Popup>
  )
}

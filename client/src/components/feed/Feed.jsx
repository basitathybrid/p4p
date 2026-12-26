import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import {
  MAX_COMMENT_LENGTH,
  MAX_POST_LENGTH,
  MAX_POST_PICTURES,
  feedRequest,
  loadFeedImage,
  loadFeedPhoto,
  prepareFeedImage,
  timeAgo,
  uploadFeedImage,
} from '../../feedApi'
import { FeedPicture } from './FeedPicture'
import { CommentReward } from './CommentReward'
import { POINTS_CHANGED_EVENT } from '../../gameCreditEvents'
import { TierPicture } from '../ui/TierPicture'
import './Feed.css'
import { trackEvent } from '../../analytics'

// Building blocks of the community feed, used by the member pages and the supervisor page.
// `role` is 'customer' or 'supervisor' and picks the login sent with each request.

// The author's own photo; their initials until it has loaded or when they have none.
export function FeedAvatar({ role, author, size = 'md', className = '' }) {
  const [url, setUrl] = useState('')
  const path = author?.photo?.path
  const version = author?.photo?.version

  useEffect(() => {
    setUrl('')
    if (!version) return undefined
    let alive = true
    loadFeedPhoto(role, { path, version }).then((value) => { if (alive) setUrl(value) }).catch(() => {})
    return () => { alive = false }
  }, [role, path, version])

  return (
    <span className={`feed-avatar feed-avatar-${size}${author?.isStaff ? ' is-staff' : ''} ${className}`} aria-hidden="true">
      {url ? <img src={url} alt="" draggable="false" onError={() => setUrl('')} /> : author?.initials || <Icon name="user" />}
    </span>
  )
}

export function TierTag({ tier }) {
  return <span className="feed-tier-tag"><TierPicture tier={tier} />{tier} Tier</span>
}

// The author's name with what they are: "Supervisor", or a player's tier while they show it.
export function AuthorName({ author }) {
  return (
    <>
      <b>{author.name}</b>
      {author.isStaff ? <span className="feed-staff-tag">Supervisor</span> : author.tier && <TierTag tier={author.tier} />}
    </>
  )
}

export function FeedImage({ role, id, alt = '', className = '', onClick }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const holder = useRef(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (visible) return undefined
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
    }, { rootMargin: '300px' })
    if (holder.current) observer.observe(holder.current)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return undefined
    let alive = true
    loadFeedImage(role, id).then((value) => { if (alive) setUrl(value) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [role, id, visible])

  const content = url
    ? <img src={url} alt={alt} draggable="false" />
    : <span className={`feed-image-wait${failed ? ' is-failed' : ''}`}>{failed ? 'Picture not available' : ''}</span>
  if (!onClick) return <span ref={holder} className={`feed-image ${className}`}>{content}</span>
  return (
    <button ref={holder} type="button" className={`feed-image ${className}`} onClick={onClick} aria-label={alt || 'View picture'}>
      {content}
    </button>
  )
}

// 1 picture full width, 2 side by side, 3 or more as a big one plus two small, with "+N".
export function FeedGallery({ role, images }) {
  const [open, setOpen] = useState(null)
  if (!images?.length) return null
  const shown = images.slice(0, 3)
  const extra = images.length - shown.length
  // A single picture keeps its own shape, within limits, so wide banners are not cut off.
  const single = images.length === 1 && images[0].width > 0 && images[0].height > 0
    ? { aspectRatio: String(Math.min(3, Math.max(0.8, images[0].width / images[0].height))) }
    : undefined
  return (
    <>
      <div className={`feed-gallery feed-gallery-${Math.min(images.length, 3)}`} style={single}>
        {shown.map((image, index) => (
          <span key={image.id} className="feed-gallery-cell">
            <FeedImage role={role} id={image.id} alt={`Picture ${index + 1} of ${images.length}`} onClick={() => setOpen(index)} />
            {index === 2 && extra > 0 && <span className="feed-gallery-more" aria-hidden="true">+{extra}</span>}
          </span>
        ))}
      </div>
      {open !== null && <FeedLightbox role={role} images={images} start={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function FeedLightbox({ role, images, start, onClose }) {
  const track = useRef(null)
  const [index, setIndex] = useState(start)

  useEffect(() => {
    const element = track.current
    if (element) element.scrollTo({ left: start * element.clientWidth, behavior: 'auto' })
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const next = Math.max(0, Math.min(images.length - 1, Math.round(element.scrollLeft / element.clientWidth) + (event.key === 'ArrowRight' ? 1 : -1)))
        element.scrollTo({ left: next * element.clientWidth, behavior: 'smooth' })
      }
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [images.length, onClose, start])

  return (
    <div className="feed-lightbox" role="dialog" aria-modal="true" aria-label="Pictures">
      <div className="feed-lightbox-bar">
        <span>{index + 1} / {images.length}</span>
        <button type="button" onClick={onClose} aria-label="Close pictures"><Icon name="x" /></button>
      </div>
      <div
        className="feed-lightbox-track"
        ref={track}
        onScroll={(event) => setIndex(Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))}
      >
        {images.map((image, position) => (
          <div className="feed-lightbox-slide" key={image.id}>
            <FeedImage role={role} id={image.id} alt={`Picture ${position + 1} of ${images.length}`} />
          </div>
        ))}
      </div>
    </div>
  )
}

function PostText({ text }) {
  const [expanded, setExpanded] = useState(false)
  if (!text) return null
  const long = text.length > 320
  return (
    <p className="feed-post-text">
      {long && !expanded ? `${text.slice(0, 300).trimEnd()}… ` : text}
      {long && !expanded && <button type="button" className="feed-link-button" onClick={() => setExpanded(true)}>See more</button>}
    </p>
  )
}

function PostMenu({ role, post, onEdit, onDelete }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const holder = useRef(null)
  const canReport = role === 'customer' && !post.isMine && !post.author.isStaff && post.status === 'approved'

  useEffect(() => {
    if (!open) return undefined
    const close = (event) => { if (!holder.current?.contains(event.target)) { setOpen(false); setConfirming(false) } }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  if (!canReport && !post.canDelete && !post.canEdit) return null

  async function report() {
    try {
      await feedRequest(role, '/reports', { method: 'POST', body: { targetType: 'post', targetId: post.id } })
      setMessage('Thanks. A supervisor will check this post.')
    } catch (error) {
      setMessage(error.message)
    }
  }

  return (
    <div className="feed-menu" ref={holder}>
      <button type="button" className="feed-icon-button" aria-label="More options for this post" aria-expanded={open} onClick={() => { setOpen((value) => !value); setMessage(''); setConfirming(false) }}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="feed-menu-list" role="menu">
          {message && <p className="feed-menu-note" role="status">{message}</p>}
          {!message && canReport && <button type="button" role="menuitem" onClick={report}><Icon name="flag" /> Report post</button>}
          {!message && post.canEdit && onEdit && <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit() }}><Icon name="edit" /> Edit text</button>}
          {!message && post.canDelete && onDelete && (
            confirming
              ? <button type="button" role="menuitem" className="is-danger" onClick={() => { setOpen(false); onDelete() }}><Icon name="trash" /> Yes, delete it</button>
              : <button type="button" role="menuitem" className="is-danger" onClick={() => setConfirming(true)}><Icon name="trash" /> Delete post</button>
          )}
        </div>
      )}
    </div>
  )
}

export function FeedComment({ role, comment, onDeleted, showPost = false }) {
  const [state, setState] = useState('')
  async function remove() {
    try {
      await feedRequest(role, `/comments/${comment.id}`, { method: 'DELETE' })
      onDeleted?.(comment)
    } catch (error) {
      setState(error.message)
    }
  }
  async function report() {
    try {
      await feedRequest(role, '/reports', { method: 'POST', body: { targetType: 'comment', targetId: comment.id } })
      setState('Reported. Thanks.')
    } catch (error) {
      setState(error.message)
    }
  }
  return (
    <div className="feed-comment">
      <FeedAvatar role={role} author={comment.author} size="sm" />
      <div className="feed-comment-body">
        <div className="feed-comment-head">
          <AuthorName author={comment.author} />
          <span className="feed-muted">{timeAgo(comment.secondsAgo)}</span>
        </div>
        {showPost && comment.postSnippet && <div className="feed-muted feed-comment-post">on “{comment.postSnippet}”</div>}
        <p>{comment.body}</p>
        <div className="feed-comment-actions">
          {comment.canDelete && <button type="button" className="feed-link-button" onClick={remove}>{role === 'supervisor' && !comment.isMine ? 'Remove' : 'Delete'}</button>}
          {role === 'customer' && !comment.isMine && !comment.author.isStaff && !state && <button type="button" className="feed-link-button" onClick={report}>Report</button>}
          {state && <span className="feed-muted" role="status">{state}</span>}
        </div>
      </div>
    </div>
  )
}

export function CommentComposer({ role, postId, onAdded, autoFocus = false }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    setError('')
    try {
      const data = await feedRequest(role, `/posts/${postId}/comments`, { method: 'POST', body: { body } })
      setText('')
      if (role === 'customer') trackEvent('feed_comment_added')
      onAdded?.(data.comment, data.reward)
      // They may just have won the post's reward: the balance on screen is read again.
      if (role === 'customer' && data.reward?.mine) window.dispatchEvent(new Event(POINTS_CHANGED_EVENT))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="feed-comment-form" onSubmit={submit}>
      <label className="sr-only" htmlFor={`comment-${postId}`}>Write a comment</label>
      <input
        id={`comment-${postId}`}
        value={text}
        maxLength={MAX_COMMENT_LENGTH}
        placeholder="Write a comment…"
        autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="feed-send" disabled={!text.trim() || busy} aria-label="Send comment"><Icon name="send" /></button>
      {error && <p className="feed-error" role="alert">{error}</p>}
    </form>
  )
}

// One post. `commentsLink` is where "Comment" goes; with `inlineComments` the 2 latest
// comments and a comment box are shown under the post (home page and supervisor list).
export function FeedPost({ role, post, isNew = false, inlineComments = false, commentsLink, onChange, onDeleted }) {
  const [current, setCurrent] = useState(post)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(post.body)
  const [error, setError] = useState('')
  const [showComposer, setShowComposer] = useState(false)

  useEffect(() => { setCurrent(post); setDraft(post.body) }, [post])
  const update = (next) => { setCurrent(next); onChange?.(next) }

  async function toggleLike() {
    const liked = !current.likedByMe
    update({ ...current, likedByMe: liked, likeCount: current.likeCount + (liked ? 1 : -1) })
    try {
      const data = await feedRequest(role, `/posts/${current.id}/like`, { method: liked ? 'POST' : 'DELETE' })
      update({ ...current, likedByMe: data.likedByMe, likeCount: data.likeCount })
    } catch (failure) {
      update(current)
      setError(failure.message)
    }
  }

  async function remove() {
    try {
      await feedRequest(role, `/posts/${current.id}`, { method: 'DELETE' })
      onDeleted?.(current)
    } catch (failure) {
      setError(failure.message)
    }
  }

  async function saveEdit() {
    try {
      const data = await feedRequest(role, `/posts/${current.id}`, { method: 'PATCH', body: { body: draft } })
      update({ ...current, body: data.post.body })
      setEditing(false)
    } catch (failure) {
      setError(failure.message)
    }
  }

  const comments = current.latestComments || []
  return (
    <article className="feed-post">
      <header className="feed-post-head">
        <FeedAvatar role={role} author={current.author} />
        <div className="feed-post-who">
          <div className="feed-author"><AuthorName author={current.author} /></div>
          <span className="feed-muted">{timeAgo(current.secondsAgo)}</span>
        </div>
        {isNew && <span className="feed-new">New</span>}
        <PostMenu role={role} post={current} onEdit={() => setEditing(true)} onDelete={remove} />
      </header>

      {editing ? (
        <div className="feed-edit">
          <label className="sr-only" htmlFor={`edit-${current.id}`}>Post text</label>
          <textarea id={`edit-${current.id}`} rows={4} value={draft} maxLength={MAX_POST_LENGTH} onChange={(event) => setDraft(event.target.value)} />
          <div className="feed-row">
            <button type="button" className="feed-button feed-button-gold" disabled={!draft.trim()} onClick={saveEdit}>Save</button>
            <button type="button" className="feed-button" onClick={() => { setEditing(false); setDraft(current.body) }}>Cancel</button>
          </div>
        </div>
      ) : <PostText text={current.body} />}

      <FeedGallery role={role} images={current.images} />
      {current.reward && <CommentReward reward={current.reward} />}

      {current.status === 'approved' && (
        <>
          <div className="feed-post-stats">
            <span>{current.likeCount} like{current.likeCount === 1 ? '' : 's'}</span>
            {commentsLink ? <Link to={commentsLink}>{current.commentCount} comment{current.commentCount === 1 ? '' : 's'}</Link> : <span>{current.commentCount} comment{current.commentCount === 1 ? '' : 's'}</span>}
          </div>
          <div className="feed-post-actions">
            <button type="button" className={current.likedByMe ? 'is-liked' : ''} aria-pressed={current.likedByMe} onClick={toggleLike}>
              <FeedPicture name={current.likedByMe ? 'liked' : 'like'} /> {current.likedByMe ? 'Liked' : 'Like'}
            </button>
            {commentsLink
              ? <Link to={commentsLink}><FeedPicture name="comment" /> Comment</Link>
              : <button type="button" onClick={() => setShowComposer(true)}><FeedPicture name="comment" /> Comment</button>}
          </div>
        </>
      )}

      {inlineComments && current.status === 'approved' && (
        <div className="feed-inline-comments">
          {comments.map((comment) => (
            <FeedComment
              key={comment.id}
              role={role}
              comment={comment}
              onDeleted={(gone) => update({ ...current, commentCount: Math.max(0, current.commentCount - 1), latestComments: comments.filter((item) => item.id !== gone.id) })}
            />
          ))}
          {current.commentCount > comments.length && commentsLink && (
            <Link className="feed-view-all" to={commentsLink}>View all {current.commentCount} comments</Link>
          )}
          {(showComposer || inlineComments) && (
            <CommentComposer
              role={role}
              postId={current.id}
              onAdded={(comment, reward) => update({ ...current, reward: reward || current.reward, commentCount: current.commentCount + 1, latestComments: [...comments, comment].slice(-2) })}
            />
          )}
        </div>
      )}
      {error && <p className="feed-error" role="alert">{error}</p>}
    </article>
  )
}

// Write a post with pictures. Pictures are shrunk and uploaded as soon as they are chosen,
// so pressing the button only sends the text and the list of pictures.
export function PostComposer({ role, author, submitLabel, note, onPosted }) {
  const [text, setText] = useState('')
  const [pictures, setPictures] = useState([])
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const fileRef = useRef(null)
  const textRef = useRef(null)
  const picturesRef = useRef(pictures)
  picturesRef.current = pictures

  // The box starts as one line and grows with the text, up to the height set in Feed.css.
  useLayoutEffect(() => {
    const box = textRef.current
    if (!box) return
    box.style.height = ''
    if (text) box.style.height = `${box.scrollHeight}px`
  }, [text])

  useEffect(() => () => picturesRef.current.forEach((picture) => URL.revokeObjectURL(picture.preview)), [])

  const patch = (localId, changes) => setPictures((list) => list.map((item) => (item.localId === localId ? { ...item, ...changes } : item)))

  async function addFiles(fileList) {
    setError('')
    const files = [...fileList]
    const room = MAX_POST_PICTURES - picturesRef.current.length
    if (files.length > room) setError(`A post can have up to ${MAX_POST_PICTURES} pictures. The first ${Math.max(room, 0)} were added.`)
    for (const file of files.slice(0, Math.max(room, 0))) {
      const localId = `${Date.now()}-${Math.random()}`
      const preview = URL.createObjectURL(file)
      setPictures((list) => [...list, { localId, preview, state: 'uploading' }])
      try {
        const prepared = await prepareFeedImage(file)
        const image = await uploadFeedImage(role, prepared)
        patch(localId, { state: 'ready', id: image.id })
      } catch (failure) {
        patch(localId, { state: 'failed', message: failure.message })
      }
    }
  }

  async function removePicture(picture) {
    setPictures((list) => list.filter((item) => item.localId !== picture.localId))
    URL.revokeObjectURL(picture.preview)
    if (picture.id) feedRequest(role, `/images/${picture.id}`, { method: 'DELETE' }).catch(() => {})
  }

  const uploading = pictures.some((picture) => picture.state === 'uploading')
  const ready = pictures.filter((picture) => picture.state === 'ready')
  const failed = pictures.filter((picture) => picture.state === 'failed')
  const busy = sending || uploading

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!text.trim() && !ready.length) {
      setError('Write something or add a picture first.')
      textRef.current?.focus()
      return
    }
    setSending(true)
    setError('')
    try {
      const data = await feedRequest(role, '/posts', { method: 'POST', body: { body: text.trim(), imageIds: ready.map((picture) => picture.id) } })
      pictures.forEach((picture) => URL.revokeObjectURL(picture.preview))
      setPictures([])
      setText('')
      if (role === 'customer') trackEvent('feed_post_created', { picture_count: ready.length })
      onPosted?.(data.post)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="feed-composer" onSubmit={submit}>
      {author && (
        <div className="feed-composer-who">
          <FeedAvatar role={role} author={author} />
          <div><div className="feed-author"><AuthorName author={author} /></div><span className="feed-muted">Posting to the Community feed</span></div>
        </div>
      )}
      <label className="sr-only" htmlFor={`composer-${role}`}>What do you want to share?</label>
      <div className="feed-composer-box">
        <textarea
          ref={textRef}
          id={`composer-${role}`}
          rows={1}
          value={text}
          maxLength={MAX_POST_LENGTH}
          placeholder={role === 'supervisor' ? 'What do you want to tell members?' : 'Share something with the community…'}
          onChange={(event) => { setText(event.target.value); setError('') }}
        />
        {pictures.length < MAX_POST_PICTURES && (
          <button type="button" className="feed-composer-add" aria-label="Add pictures" title="Add pictures" onClick={() => fileRef.current?.click()}>
            <FeedPicture name="photo" />
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => { addFiles(event.target.files); event.target.value = '' }}
        />
      </div>
      {pictures.length > 0 && (
        <div className="feed-composer-pictures">
          {pictures.map((picture) => (
            <div key={picture.localId} className={`feed-composer-picture is-${picture.state}`}>
              <img src={picture.preview} alt="" />
              {picture.state === 'uploading' && <span className="feed-composer-state">Adding…</span>}
              {picture.state === 'failed' && <span className="feed-composer-state">Couldn't add</span>}
              <button type="button" aria-label="Remove picture" onClick={() => removePicture(picture)}><Icon name="x" /></button>
            </div>
          ))}
        </div>
      )}
      {failed.length > 0 && <p className="feed-error" role="alert">{failed[0].message || 'A picture could not be added.'}</p>}
      {note && <div className="feed-composer-note"><Icon name="shield" /><span>{note}</span></div>}
      {error && <p className="feed-error" role="alert">{error}</p>}
      <button type="submit" className="feed-button feed-button-gold feed-button-wide" disabled={busy}>
        {sending ? 'Sending…' : uploading ? 'Adding pictures…' : submitLabel}
      </button>
    </form>
  )
}

// Infinite list helper: calls onMore when the sentinel scrolls into view.
export function LoadMore({ onMore, busy, hasMore }) {
  const holder = useRef(null)
  useEffect(() => {
    if (!hasMore || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onMore()
    }, { rootMargin: '400px' })
    if (holder.current) observer.observe(holder.current)
    return () => observer.disconnect()
  }, [hasMore, onMore])
  if (!hasMore) return null
  return (
    <div ref={holder} className="feed-load-more">
      <button type="button" className="feed-button" disabled={busy} onClick={onMore}>{busy ? 'Loading…' : 'Show older posts'}</button>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupportPreviewKind } from '../../supportChat'
import { Icon } from './Icon'
import './SupportAttachment.css'

// Shows a chat attachment: photos appear in the chat (tap to see full size), videos show their
// first picture and play in place, and every file keeps its download button. Photos need the
// chat login, so they are fetched with `load` and shown from a local object URL; videos play
// from a link (`videoLink`), so nobody waits for a whole big video.
export function SupportAttachment({ message, load, videoLink, onDownload, onResize }) {
  const kind = getSupportPreviewKind(message.attachmentType)
  const holder = useRef(null)
  const urlRef = useRef('')
  const [url, setUrl] = useState('')
  const [state, setState] = useState('idle')
  const [visible, setVisible] = useState(false)
  const [full, setFull] = useState(false)

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  // Photos and videos load only once they scroll near the screen.
  useEffect(() => {
    if (kind === 'file' || visible) return undefined
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
    }, { rootMargin: '200px' })
    if (holder.current) observer.observe(holder.current)
    return () => observer.disconnect()
  }, [kind, visible])

  async function fetchPreview() {
    if (urlRef.current || state === 'loading') return
    setState('loading')
    try {
      const blob = await load(message)
      urlRef.current = URL.createObjectURL(blob)
      setUrl(urlRef.current)
      setState('ready')
    } catch {
      setState('failed')
    }
  }

  useEffect(() => {
    if (kind === 'image' && visible) fetchPreview()
    // fetchPreview only depends on refs and props that do not change for a message.
  }, [kind, visible])

  useEffect(() => {
    if (!full) return undefined
    const close = (event) => { if (event.key === 'Escape') setFull(false) }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [full])

  return (
    <div className="support-attachment" ref={holder}>
      {kind === 'image' && (
        state === 'ready'
          ? <button type="button" className="support-attachment-image" onClick={() => setFull(true)} aria-label={`View ${message.attachmentName} full size`}>
              <img src={url} alt={message.attachmentName} onLoad={onResize} />
            </button>
          : state === 'failed'
            ? <button type="button" className="support-attachment-placeholder" onClick={fetchPreview}>Photo could not be shown. Tap to try again</button>
            : <div className="support-attachment-placeholder" role="status">Loading photo…</div>
      )}
      {kind === 'video' && <SupportVideo message={message} videoLink={videoLink} visible={visible} onResize={onResize} />}
      <button type="button" className="support-attachment-download" onClick={() => onDownload(message)}>
        Download {message.attachmentName}
      </button>
      {full && (
        <div className="support-attachment-viewer" role="dialog" aria-modal="true" aria-label={message.attachmentName} onClick={() => setFull(false)}>
          <img src={url} alt={message.attachmentName} />
          <button type="button" onClick={() => setFull(false)}>Close</button>
        </div>
      )}
    </div>
  )
}

// A video with its first picture (only its beginning is fetched for that) and a play button.
function SupportVideo({ message, videoLink, visible, onResize }) {
  const video = useRef(null)
  const [url, setUrl] = useState('')
  const [state, setState] = useState('loading') // loading, ready, playing, failed or unplayable
  // Links end after some hours, so an error first gets a new link; the second time it is the video.
  const retried = useRef(false)

  const open = useCallback(async () => {
    setState('loading')
    try {
      // The start of the video counts as "0.1 s", or iPhones show no picture before it plays.
      setUrl(`${await videoLink(message)}#t=0.1`)
    } catch {
      setState('failed')
    }
  }, [message.id, videoLink])
  useEffect(() => { if (visible) open() }, [visible, open])

  const onError = () => {
    if (retried.current) { setState('unplayable'); return }
    retried.current = true
    setUrl('')
    open()
  }

  if (state === 'failed') return <button type="button" className="support-attachment-placeholder" onClick={open}>Video could not be loaded. Tap to try again</button>
  // Some computers have no player for iPhone videos: they give an error, or sound without a picture.
  if (state === 'unplayable') return <p className="support-attachment-note" role="status">This device can&apos;t play this video here. Download it to watch it.</p>
  return (
    <div className="support-video">
      {url && <video
        ref={video}
        src={url}
        preload="metadata"
        playsInline
        controls={state === 'playing'}
        aria-label={message.attachmentName}
        onLoadedMetadata={(event) => {
          if (!event.currentTarget.videoWidth) { setState('unplayable'); return }
          setState((now) => (now === 'loading' ? 'ready' : now))
          onResize?.()
        }}
        onPlay={() => setState('playing')}
        onError={onError}
      />}
      {state !== 'playing' && (
        <button type="button" className="support-video-play" disabled={!url} aria-label={`Play ${message.attachmentName}`} onClick={() => video.current?.play().catch(() => {})}>
          <span aria-hidden="true">{state === 'loading' ? '…' : '▶'}</span>
        </button>
      )}
    </div>
  )
}

// A small picture of the photo or video chosen to be sent; other files get the paperclip.
export function ChosenFilePicture({ file }) {
  const kind = getSupportPreviewKind(file.type)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (kind === 'file') return undefined
    const own = URL.createObjectURL(file)
    setUrl(own)
    return () => { setUrl(''); URL.revokeObjectURL(own) }
  }, [file, kind])
  if (kind === 'file' || !url) return <Icon name="paperclip" />
  return kind === 'image'
    ? <img className="chosen-file-picture" src={url} alt="" onError={() => setUrl('')} />
    : <video className="chosen-file-picture" src={`${url}#t=0.1`} preload="metadata" muted playsInline aria-hidden="true" onError={() => setUrl('')} />
}

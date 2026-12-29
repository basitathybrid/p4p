import { useEffect, useRef, useState } from 'react'
import { getSupportPreviewKind } from '../../supportChat'
import './SupportAttachment.css'

// Shows a chat attachment: photos appear in the chat (tap to see full size), videos play
// in place after a tap (so nobody downloads a big video by accident), and every file keeps
// its download button. Attachments need the chat login, so they are fetched with `load`
// and shown from a local object URL.
export function SupportAttachment({ message, load, onDownload, onResize }) {
  const kind = getSupportPreviewKind(message.attachmentType)
  const holder = useRef(null)
  const urlRef = useRef('')
  const [url, setUrl] = useState('')
  const [state, setState] = useState('idle')
  const [visible, setVisible] = useState(false)
  const [full, setFull] = useState(false)
  // Some computers have no player for iPhone videos: they give an error, or sound without a picture.
  const [unplayable, setUnplayable] = useState(false)

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  // Load photos only once they scroll near the screen.
  useEffect(() => {
    if (kind !== 'image' || visible) return undefined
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
      {kind === 'video' && unplayable && <p className="support-attachment-note" role="status">This device can’t play this video here. Download it to watch it.</p>}
      {kind === 'video' && !unplayable && (
        state === 'ready'
          ? <video src={url} controls playsInline autoPlay onError={() => setUnplayable(true)} onLoadedMetadata={(event) => { if (!event.currentTarget.videoWidth) setUnplayable(true); onResize?.() }} aria-label={message.attachmentName} />
          : <button type="button" className="support-attachment-play" onClick={fetchPreview} disabled={state === 'loading'}>
              {state === 'loading' ? 'Loading video…' : state === 'failed' ? 'Video could not be loaded. Try again' : '▶ Play video'}
            </button>
      )}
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

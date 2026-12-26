import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

const CLOSE_MS = 320 // as long as the closing animation in homeExtras.css

// Explains one of the home page's options. A real dialog, so the keyboard stays inside it, Esc
// closes it, and the page behind is dimmed and cannot be used meanwhile.
export function HomeInfoPopup({ info, onClose }) {
  const dialog = useRef(null)
  const [closing, setClosing] = useState(false)
  const done = useRef(onClose)
  done.current = onClose

  useEffect(() => {
    const element = dialog.current
    // iPhones older than iOS 15.4 have no dialogs: there it is a plain box over the page.
    if (!element.showModal) { element.setAttribute('open', ''); return undefined }
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    if (!closing) return undefined
    const timer = setTimeout(() => done.current(), CLOSE_MS)
    return () => clearTimeout(timer)
  }, [closing])

  return (
    <dialog
      ref={dialog}
      className={`home-info${closing ? ' is-closing' : ''}`}
      aria-labelledby="home-info-title"
      aria-describedby="home-info-text"
      onCancel={(event) => { event.preventDefault(); setClosing(true) }}
      onClick={(event) => { if (event.target === event.currentTarget) setClosing(true) }}
    >
      <div className="home-info-card">
        <button type="button" className="home-info-close" aria-label="Close" onClick={() => setClosing(true)}><Icon name="x" /></button>
        <span className="home-info-icon" aria-hidden="true">{info.icon}</span>
        <h2 id="home-info-title">{info.title}</h2>
        <p id="home-info-text">{info.text}</p>
      </div>
    </dialog>
  )
}

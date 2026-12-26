import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import './Popup.css'

const CLOSE_MS = 320 // as long as the closing animation in Popup.css

// A box over the dimmed page, with an X. A real dialog, so the keyboard stays inside it, Esc
// closes it, and the page behind cannot be used meanwhile.
export function Popup({ className = '', labelledBy, describedBy, onClose, children }) {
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
      className={`popup ${className}${closing ? ' is-closing' : ''}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => { event.preventDefault(); setClosing(true) }}
      onClick={(event) => { if (event.target === event.currentTarget) setClosing(true) }}
    >
      <div className="popup-card">
        <button type="button" className="popup-close" aria-label="Close" onClick={() => setClosing(true)}><Icon name="x" /></button>
        {children}
      </div>
    </dialog>
  )
}

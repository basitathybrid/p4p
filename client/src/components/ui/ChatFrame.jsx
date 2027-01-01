import { useLayoutEffect, useRef } from 'react'
import lionPicture from '../../assets/play4perks-icon.png'
import { useKeyboardFit } from './chatFit'
import './ChatBox.css'

// The frame of the players' chat (Damian's picture of 2027-01-01): a box over the page with its top bar,
// the buttons that fold it, fill the screen and close it, and the point over the Chat button.
// `size` is open, folded or full.
export function ChatFrame({ size, onSize, onClose, hidden, unread = 0, support, children }) {
  const box = useRef(null)
  const folded = size === 'folded'
  useKeyboardFit(box, !folded && !hidden)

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

  return (
    <section ref={box} className={`chat-box is-${size}`} aria-label="P4P Chat" hidden={hidden}>
      <header className="chat-box-head">
        <img className="chat-box-lion" src={lionPicture} alt="" />
        <div className="chat-box-title">
          <h2>P4P Chat{folded && unread > 0 && <em aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</em>}</h2>
          {support}
        </div>
        <button type="button" className="chat-box-key" aria-label={folded ? 'Open the chat' : 'Minimize the chat'} onClick={() => onSize(folded ? 'open' : 'folded')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{folded ? <path d="m6 15 6-6 6 6" /> : <path d="M6 12h12" />}</svg>
        </button>
        <button type="button" className="chat-box-key" aria-label={size === 'full' ? 'Make the chat smaller' : 'Make the chat full screen'} onClick={() => onSize(size === 'full' ? 'open' : 'full')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{size === 'full' ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5" />}</svg>
        </button>
        <button type="button" className="chat-box-key" aria-label="Close the chat" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      {!folded && children}
      <svg className="chat-box-tip" viewBox="0 0 26 15" aria-hidden="true"><path d="M1 0 13 13 25 0" /></svg>
    </section>
  )
}

export function SendArrow() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 4.4c-.3-.9.6-1.7 1.4-1.3l15 7.8c.9.5.9 1.7 0 2.2l-15 7.8c-.8.4-1.7-.4-1.4-1.3L6.5 13.3 13 12 6.5 10.7z" /></svg>
}

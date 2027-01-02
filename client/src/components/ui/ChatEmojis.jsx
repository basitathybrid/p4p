import { useEffect, useRef, useState } from 'react'
import stills from '../../assets/emojis/stills.png'
import { EMOJI_GROUPS } from '../../data/emojis'
import { bigEmojis, MOVING, movingFile, movingPlace, withEmoji } from '../../movingEmojis'
import { Icon } from './Icon'
import './ChatEmojis.css'

const files = import.meta.glob('../../assets/emojis/moving/*.png', { eager: true, query: '?url', import: 'default' })
const IN_ROW = 12
const ROWS = Math.ceil(MOVING.length / IN_ROW)
const stillStyle = (place) => ({ backgroundImage: `url("${stills}")`, backgroundPosition: `${(place % IN_ROW) * 100 / (IN_ROW - 1)}% ${Math.floor(place / IN_ROW) * 100 / (ROWS - 1)}%` })
const TABS = [{ icon: '🔥', name: 'Moving emojis', moving: true }, ...EMOJI_GROUPS.slice(1)]

// Words of a chat message. One to three emojis alone are big, and the ones we have a film of move.
export function MessageWords({ as: Tag = 'span', body }) {
  const emojis = bigEmojis(body)
  if (!emojis) return <Tag>{body}</Tag>
  return (
    <Tag className={`big-emojis${emojis.length > 1 ? ' is-many' : ''}`} role="img" aria-label={body}>
      {emojis.map((emoji, index) => {
        const place = movingPlace(emoji)
        return place < 0 ? <b key={index}>{emoji}</b> : <i key={index} className="emoji-still" style={stillStyle(place)}><MovingPicture place={place} /></i>
      })}
    </Tag>
  )
}

// It stands still until its film is here, and for people who asked their device for less movement.
function MovingPicture({ place }) {
  const [ready, setReady] = useState(false)
  const [still] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  if (still) return null
  return <img src={files[`../../assets/emojis/moving/${movingFile(place)}.png`]} alt="" draggable={false} className={ready ? 'is-ready' : undefined} onLoad={() => setReady(true)} />
}

// The message box with the emoji button in it, and the panel above it. `box` is the ref of the message box.
export function EmojiBox({ box, text, onText, disabled = false, children }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState(0)
  const grid = useRef(null)
  const shown = open && !disabled
  const byTouch = () => window.matchMedia?.('(pointer: coarse)').matches

  useEffect(() => { if (grid.current) grid.current.scrollTop = 0 }, [tab])

  function toggle() {
    // On a phone the panel takes the place of the keyboard.
    if (!open && byTouch()) box.current?.blur()
    setOpen(!open)
  }
  function add(emoji) {
    const next = withEmoji(text, emoji, box.current?.selectionStart, box.current?.selectionEnd)
    if (next.text.length > box.current.maxLength) return
    onText(next.text)
    requestAnimationFrame(() => {
      box.current?.setSelectionRange(next.at, next.at)
      if (!byTouch()) box.current?.focus()
    })
  }
  const emojis = TABS[tab].moving ? MOVING : TABS[tab].list

  return (
    <>
      {shown && (
        <div className="emoji-panel" role="group" aria-label="Emojis" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); box.current?.focus() } }}>
          <div className="emoji-tabs" role="tablist" aria-label="Kinds of emojis">
            {TABS.map((item, index) => <button key={item.name} type="button" role="tab" aria-selected={index === tab} aria-label={item.name} title={item.name} onMouseDown={(event) => event.preventDefault()} onClick={() => setTab(index)}>{item.icon}</button>)}
          </div>
          <div className="emoji-grid" ref={grid} role="tabpanel" aria-label={TABS[tab].name}>
            {emojis.map((emoji, index) => (
              <button key={emoji} type="button" aria-label={emoji} onMouseDown={(event) => event.preventDefault()} onClick={() => add(emoji)}>
                {TABS[tab].moving ? <i className="emoji-still" style={stillStyle(index)} /> : emoji}
              </button>
            ))}
            {TABS[tab].moving && <p>Moving emojis: Noto by Google, CC BY 4.0</p>}
          </div>
        </div>
      )}
      <div className="emoji-box" onFocus={(event) => { if (open && event.target === box.current && byTouch()) setOpen(false) }}>
        {children}
        <button type="button" className="emoji-button" aria-label="Emojis" title="Emojis" aria-expanded={shown} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={toggle}><Icon name="smile" /></button>
      </div>
    </>
  )
}

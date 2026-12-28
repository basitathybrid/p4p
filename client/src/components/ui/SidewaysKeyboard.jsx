import { useEffect, useRef, useState } from 'react'
import { EMOJI_GROUPS } from '../../data/emojis'
import './SidewaysKeyboard.css'

const NAME_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']
const CHAT_ROWS = { letters: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], numbers: ['1234567890', '-/:;()$&@"', "*+=#%_'"] }

// Without the last character. An emoji is several characters to the computer, one to the player.
function withoutLast(text) {
  if (window.Intl?.Segmenter) {
    const parts = [...new Intl.Segmenter().segment(text)]
    return text.slice(0, parts.at(-1)?.index ?? 0)
  }
  return [...text].slice(0, -1).join('')
}

// A key works the moment it is touched, so quick typing with two thumbs loses no letters.
// The click without a finger or mouse is for screen readers and the Enter key.
function Key({ press, label, className, children, ...rest }) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onPointerDown={(event) => { if (event.button === 0) press() }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => { if (event.detail === 0) press() }}
      {...rest}
    >{children}</button>
  )
}

// The box with what was typed so far; a long message shows its end.
export function SidewaysBox({ text, placeholder, label }) {
  const box = useRef(null)
  useEffect(() => { box.current.scrollLeft = box.current.scrollWidth }, [text])
  return (
    <div className="sideways-box" ref={box} role="textbox" aria-readonly="true" aria-label={label}>
      {text}<i />{!text && <span>{placeholder}</span>}
    </div>
  )
}

function DeleteKey({ press }) {
  const timer = useRef(0)
  const latest = useRef(press)
  latest.current = press
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  // Held down, it keeps deleting.
  function start() {
    stop()
    latest.current()
    const again = () => { latest.current(); timer.current = setTimeout(again, 70) }
    timer.current = setTimeout(again, 450)
  }
  return <Key className="is-wide" label="Delete" press={() => latest.current()} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>⌫</Key>
}

// A phone's own keyboard always follows the phone, and a website cannot turn it. On a page we turned
// sideways this one is used instead: it lies the same way as the page.
// "chat" is for messages: signs and emojis too. Without it: names, with the numbers always there.
export function SidewaysKeyboard({ value, maxLength, chat = false, onChange, onDone, onCancel }) {
  const [shift, setShift] = useState(false)
  const [mode, setMode] = useState('letters')
  const [group, setGroup] = useState(0)
  // Like the phone's own: a capital at the start of every word of a name, or every sentence of a message.
  const capital = shift || (chat ? /(^|[.!?]\s+)$/.test(value) : !value || value.endsWith(' '))

  function add(key) {
    setShift(false)
    if (value.length + key.length <= maxLength) onChange(value + key)
  }
  const erase = () => { if (value) onChange(withoutLast(value)) }

  // A real keyboard, for example on a tablet, keeps working.
  useEffect(() => {
    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const onButton = event.target.tagName === 'BUTTON'
      if (event.key === 'Escape') onCancel()
      else if (event.key === 'Backspace') erase()
      else if (event.key.length === 1 && !(onButton && event.key === ' ')) add(event.key)
      else if (event.key === 'Enter' && !onButton) onDone()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const key = (sign) => <Key key={sign} press={() => add(sign)}>{sign}</Key>
  // These change what is under the finger, so they wait until it is lifted.
  const modeKey = (next, sign, label) => <button type="button" className="is-mode" aria-label={label} onMouseDown={(event) => event.preventDefault()} onClick={() => setMode(next)}>{sign}</button>
  const space = <Key className="is-space" press={() => add(' ')}>space</Key>

  if (chat && mode === 'emoji') {
    return (
      <div className="sideways-keys is-emoji" role="group" aria-label="Emojis">
        <div className="sideways-emoji-tabs">
          {EMOJI_GROUPS.map((item, index) => (
            <button type="button" key={item.name} aria-label={item.name} aria-pressed={index === group} className={index === group ? 'is-on' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => setGroup(index)}>{item.icon}</button>
          ))}
        </div>
        {/* A new list for every group, so each starts at its top. */}
        <div className="sideways-emoji-list" key={group}>
          {EMOJI_GROUPS[group].list.map((emoji) => (
            <button type="button" key={emoji} onMouseDown={(event) => event.preventDefault()} onClick={() => add(emoji)}>{emoji}</button>
          ))}
        </div>
        <div>{modeKey('letters', 'ABC', 'Letters')}{space}<DeleteKey press={erase} /></div>
      </div>
    )
  }

  const rows = chat ? CHAT_ROWS[mode] : NAME_ROWS
  const last = rows.length - 1
  return (
    <div className="sideways-keys" role="group" aria-label="Keyboard">
      {rows.map((row, index) => (
        <div key={row}>
          {index === last && mode === 'letters' && <Key className={`is-wide${capital ? ' is-on' : ''}`} label="Capital letter" aria-pressed={capital} press={() => setShift(!shift)}>⇧</Key>}
          {[...row].map((letter) => key(capital && mode === 'letters' ? letter.toUpperCase() : letter))}
          {index === last && <DeleteKey press={erase} />}
        </div>
      ))}
      {chat ? (
        <div>
          {mode === 'letters' ? modeKey('numbers', '123', 'Numbers and signs') : modeKey('letters', 'ABC', 'Letters')}
          {modeKey('emoji', '😀', 'Emojis')}
          {key(',')}{space}{key('.')}{key('?')}{key('!')}
        </div>
      ) : (
        <div>{key('.')}{key('_')}{space}{key('-')}{key("'")}</div>
      )}
    </div>
  )
}

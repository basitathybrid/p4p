import { useEffect, useState } from 'react'
import './SidewaysKeyboard.css'

const ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']
const MARKS = ['.', '_', '-', "'"]

// A phone's own keyboard always follows the phone, and a website cannot turn it. On a page we turned
// sideways this one is used instead: it lies the same way as the page. For short names only.
export function SidewaysKeyboard({ value, maxLength, onChange, onDone, onCancel }) {
  const [shift, setShift] = useState(false)
  // Like the phone's own: a capital at the start of every word.
  const capital = shift || !value || value.endsWith(' ')

  function add(key) {
    setShift(false)
    if (value.length < maxLength) onChange(value + key)
  }
  const erase = () => onChange(value.slice(0, -1))

  // A real keyboard, for example on a tablet, keeps working.
  useEffect(() => {
    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Escape') onCancel()
      else if (event.key === 'Backspace') erase()
      else if (event.key.length === 1 && value.length < maxLength && event.target.tagName !== 'BUTTON') onChange(value + event.key)
      else if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') onDone()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="sideways-keys" role="group" aria-label="Keyboard">
      {ROWS.map((row, index) => (
        <div key={row}>
          {index === 3 && <button type="button" className={`is-wide${capital ? ' is-on' : ''}`} aria-label="Capital letter" aria-pressed={capital} onClick={() => setShift(!shift)}>⇧</button>}
          {[...row].map((letter) => {
            const key = capital ? letter.toUpperCase() : letter
            return <button type="button" key={letter} onClick={() => add(key)}>{key}</button>
          })}
          {index === 3 && <button type="button" className="is-wide" aria-label="Delete" onClick={erase}>⌫</button>}
        </div>
      ))}
      <div>
        {MARKS.slice(0, 2).map((key) => <button type="button" key={key} onClick={() => add(key)}>{key}</button>)}
        <button type="button" className="is-space" onClick={() => add(' ')}>space</button>
        {MARKS.slice(2).map((key) => <button type="button" key={key} onClick={() => add(key)}>{key}</button>)}
      </div>
    </div>
  )
}

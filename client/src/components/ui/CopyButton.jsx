import { useState } from 'react'
import { Icon } from './Icon'
import './CopyButton.css'

// Older browsers and pages without https have no clipboard: copy through a hidden box instead.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const box = document.createElement('textarea')
    box.value = text
    box.readOnly = true
    box.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(box)
    box.select()
    const copied = document.execCommand('copy')
    box.remove()
    if (!copied) throw new Error('Copy failed')
  }
}

// A small button beside something staff type into a game, such as a Mobile ID.
export function CopyButton({ text, label = 'Mobile ID' }) {
  const [state, setState] = useState('')
  if (!text) return null
  const copy = async (event) => {
    event.stopPropagation()
    try { await copyText(text); setState('done') } catch { setState('failed') }
    window.setTimeout(() => setState(''), 1800)
  }
  return (
    <button type="button" className={`copy-button${state ? ` is-${state}` : ''}`} onClick={copy} onKeyDown={(event) => event.stopPropagation()} aria-label={`Copy ${label} ${text}`} title={`Copy ${label}`}>
      <Icon name={state === 'done' ? 'check' : state === 'failed' ? 'x' : 'copy'} />
      <span role="status">{state === 'done' ? 'Copied' : state === 'failed' ? 'Hold the text to copy' : ''}</span>
    </button>
  )
}

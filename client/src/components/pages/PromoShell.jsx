import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { TilePicture } from '../ui/PageTitle'
import { useViewOnly } from '../../viewOnly'
import { REVEAL, swipeEnd, swipeKind, swipeOffset } from '../../swipeRemove'

// The parts of the staff's Promos page (Damian's design, 2026-12-29): the title, the box that adds
// a promo, and the card every promo opens and closes in.

export function PromosHero() {
  const viewOnly = useViewOnly()
  return (
    <header className="pm-hero">
      <h1><TilePicture name="promos" className="pm-hero-picture" /><span>Promos</span></h1>
      <p>{viewOnly ? 'See all promotions and who got them.' : 'Create, manage, and track all promotions.'}</p>
    </header>
  )
}

// A button that opens a short list. It closes with Escape or a tap anywhere else.
function Menu({ label, icon, options, value, onChoose, open, setOpen, className }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const close = (event) => { if (event.key === 'Escape' || (event.type === 'pointerdown' && !ref.current?.contains(event.target))) setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [open, setOpen])
  return (
    <div className={`pm-menu ${className}${open ? ' is-open' : ''}`} ref={ref}>
      <button type="button" className="pm-menu-button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon && <Icon name={icon} />}<span>{options.find((option) => option.key === value)?.label || label}</span><Icon name="chevron-down" className="pm-chevron" />
      </button>
      {open && (
        <ul>
          {options.map((option) => (
            <li key={option.key}><button type="button" className={option.key === value ? 'is-on' : undefined} onClick={() => { onChoose(option.key); setOpen(false) }}>{option.icon && <Icon name={option.icon} />}{option.label}</button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CreatePromo({ types, onAdd }) {
  const [type, setType] = useState('')
  const [open, setOpen] = useState(false)
  return (
    <section className="pm-create" aria-label="Create new promo">
      <span className="pm-plus" aria-hidden="true"><Icon name="plus" /></span>
      <div className="pm-create-words"><h2>Create New Promo</h2><p>Choose a promo type to get started.</p></div>
      <Menu className="pm-types" label="Select Promo Type" options={types} value={type} onChoose={setType} open={open} setOpen={setOpen} />
      <button type="button" className="pm-add" onClick={() => { if (type) { onAdd(type); setType('') } else setOpen(true) }}><Icon name="plus" /> Add Promo</button>
    </section>
  )
}

const SHOW = [{ key: 'all', label: 'All Promos' }, { key: 'on', label: 'Live' }, { key: 'off', label: 'Hidden' }]

export function PromoListHead({ count, search, setSearch, show, setShow }) {
  const [searching, setSearching] = useState(false)
  const [open, setOpen] = useState(false)
  return (
    <div className="pm-list-head">
      <Icon name="layers" className="pm-layers" />
      <h2>Your Promos ({count})</h2>
      <button type="button" className={`pm-find${searching ? ' is-on' : ''}`} aria-label="Search promos" aria-expanded={searching} onClick={() => { setSearching(!searching); setSearch('') }}><Icon name={searching ? 'x' : 'search'} /></button>
      <Menu className="pm-show" icon="filter" label="All Promos" options={SHOW} value={show} onChoose={setShow} open={open} setOpen={setOpen} />
      {searching && <input type="search" className="pm-search" autoFocus placeholder="Search your promos" aria-label="Search your promos" value={search} onChange={(event) => setSearch(event.target.value)} />}
    </div>
  )
}

// One of a few answers, as buttons in a row.
export function Choice({ label, options, value, onChange, hint }) {
  return (
    <fieldset className="pm-choice">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <button key={String(option.value)} type="button" className={option.value === value ? 'is-on' : undefined} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </fieldset>
  )
}

// Under a promo's settings: whether it skips the $25 limit of Bronze players.
export const TierLine = ({ noLimit }) => <p className="pm-tier"><Icon name={noLimit ? 'check' : 'lock'} /> {noLimit ? 'Full points for every tier' : 'Bronze players: up to $25 in 30 days'}</p>

export const OFF_FIRST = 'Switch it off first. Only a hidden promo can be removed.'

// Swiping a promo to the right (or dragging it with a mouse) shows Remove. `onRemove` takes it off
// the list and throws when that fails; without it the promo cannot be swiped.
function useSwipeRemove(live, onRemove) {
  const [x, setX] = useState(0)
  const [held, setHeld] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  const finger = useRef(null)
  const swiped = useRef(false)
  const shown = x === REVEAL && !held

  useEffect(() => {
    if (!shown) return undefined
    const close = (event) => { if (event.key === 'Escape' || (event.type === 'pointerdown' && !box.current?.contains(event.target))) setX(0) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [shown])
  useEffect(() => {
    if (!note) return undefined
    const timer = setTimeout(() => setNote(''), 5000)
    return () => clearTimeout(timer)
  }, [note])

  const across = (event) => event.clientX - finger.current.x
  const stop = (event, lifted) => {
    if (finger.current?.id !== event.pointerId) return
    if (finger.current.swiping) {
      const { rest, refused } = swipeEnd(finger.current.from, lifted ? across(event) : 0, !live)
      setX(rest)
      setHeld(false)
      if (refused) setNote(OFF_FIRST)
      // The click that follows a swipe must not open the card.
      swiped.current = true
      setTimeout(() => { swiped.current = false }, 60)
    }
    finger.current = null
  }
  const handlers = !onRemove ? {} : {
    onPointerDown: (event) => {
      if (busy || !event.isPrimary || event.button !== 0 || event.target.closest('.pm-power')) return
      finger.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: x, swiping: false }
    },
    onPointerMove: (event) => {
      if (finger.current?.id !== event.pointerId) return
      if (!finger.current.swiping) {
        const kind = swipeKind(across(event), event.clientY - finger.current.y)
        if (!kind) return
        if (kind === 'scroll') { finger.current = null; return }
        finger.current.swiping = true
        event.currentTarget.setPointerCapture(event.pointerId)
        setNote('')
        setHeld(true)
      }
      setX(swipeOffset(finger.current.from, across(event), !live))
    },
    onPointerUp: (event) => stop(event, true),
    onPointerCancel: (event) => stop(event, false),
    onDragStart: (event) => event.preventDefault(),
  }
  const onClickCapture = (event) => {
    if (!swiped.current && !shown) return
    event.preventDefault()
    event.stopPropagation()
    if (!swiped.current) setX(0)
  }
  const remove = async () => {
    setBusy(true)
    try {
      await onRemove()
    } catch (problem) {
      setNote(problem.message)
      setX(0)
    }
    setBusy(false)
  }
  return { x, held, note, busy, box, handlers, onClickCapture, remove }
}

// One promo. Closed: its name, what it does and a pill. Open: its state, the switch and the rest.
// `state` is { label, tone: 'on' | 'off' | 'wait', line }.
export function PromoShell({ id, picture, title, about, state, open, onOpen, on, onSwitch, live, onRemove: removable, children }) {
  const viewOnly = useViewOnly()
  const onRemove = viewOnly ? undefined : removable
  const swipe = useSwipeRemove(live, onRemove)
  return (
    <div className={`pm-swipe${swipe.x ? ' is-swiped' : ''}${swipe.held ? ' is-held' : ''}`} ref={swipe.box}>
      {swipe.x > 0 && !live && <button type="button" className="pm-swipe-remove" style={{ width: REVEAL - 8 }} disabled={swipe.busy} aria-label={`Remove ${title}`} onClick={swipe.remove}><Icon name="trash" />{swipe.busy ? 'Removing…' : 'Remove'}</button>}
      <section className={`gc-supervisor pm-card is-${state.tone}${open ? ' is-open' : ''}`} id={`promo-${id}`} style={swipe.x ? { transform: `translateX(${swipe.x}px)` } : undefined} onClickCapture={swipe.onClickCapture}>
        <div className={`pm-top${onRemove ? ' can-swipe' : ''}`} {...swipe.handlers}>
          <TilePicture name={picture} className="pm-picture" />
          <div className="pm-words">
            <h3><button type="button" aria-expanded={open} onClick={onOpen}>{title}</button></h3>
            <p className={open ? 'pm-line' : undefined}>{open ? state.line : about}</p>
          </div>
          {open && !viewOnly ? (
            <label className="gc-toggle pm-power">
              <input type="checkbox" checked={on} aria-label={`${title} on or off`} onChange={(event) => onSwitch(event.target.checked)} />
              <span aria-hidden="true" />
            </label>
          ) : <span className="pm-pill">{state.tone === 'off' && <Icon name="eyeOff" />}{state.label}</span>}
          <Icon name="chevron-down" className="pm-chevron" />
        </div>
        {swipe.note && <p className="pm-note" role="status">{swipe.note}</p>}
        {open && <div className="pm-body">{children}</div>}
      </section>
    </div>
  )
}

export function PromoTiles({ tiles }) {
  return (
    <dl className={`pm-tiles${tiles[0].icon === 'calendar' ? ' is-time' : tiles.length === 3 ? ' is-three' : ''}`}>
      {tiles.map(({ icon, label, value, note }) => <div key={label}><Icon name={icon} /><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>)}
    </dl>
  )
}

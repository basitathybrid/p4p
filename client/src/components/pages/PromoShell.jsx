import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { TilePicture } from '../ui/PageTitle'

// The parts of the staff's Promos page (Damian's design, 2026-12-29): the title, the box that adds
// a promo, and the card every promo opens and closes in.

export function PromosHero() {
  return (
    <header className="pm-hero">
      <h1><TilePicture name="promos" className="pm-hero-picture" /><span>Promos</span></h1>
      <p>Create, manage, and track all promotions.</p>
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

// One promo. Closed: its name, what it does and a pill. Open: its state, the switch and the rest.
// `state` is { label, tone: 'on' | 'off' | 'wait', line }.
export function PromoShell({ id, picture, title, about, state, open, onOpen, on, onSwitch, children }) {
  return (
    <section className={`gc-supervisor pm-card is-${state.tone}${open ? ' is-open' : ''}`} id={`promo-${id}`}>
      <div className="pm-top">
        <TilePicture name={picture} className="pm-picture" />
        <div className="pm-words">
          <h3><button type="button" aria-expanded={open} onClick={onOpen}>{title}</button></h3>
          <p className={open ? 'pm-line' : undefined}>{open ? state.line : about}</p>
        </div>
        {open ? (
          <label className="gc-toggle pm-power">
            <input type="checkbox" checked={on} aria-label={`${title} on or off`} onChange={(event) => onSwitch(event.target.checked)} />
            <span aria-hidden="true" />
          </label>
        ) : <span className="pm-pill">{state.tone === 'off' && <Icon name="eyeOff" />}{state.label}</span>}
        <Icon name="chevron-down" className="pm-chevron" />
      </div>
      {open && <div className="pm-body">{children}</div>}
    </section>
  )
}

export function PromoTiles({ tiles }) {
  return (
    <dl className={`pm-tiles${tiles[0].icon === 'calendar' ? ' is-time' : ''}`}>
      {tiles.map(({ icon, label, value, note }) => <div key={label}><Icon name={icon} /><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>)}
    </dl>
  )
}

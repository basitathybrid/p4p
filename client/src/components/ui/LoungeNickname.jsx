import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import config from '../../config'
import { initials } from '../../initials'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { TilePicture } from './PageTitle'
import { SidewaysBox, SidewaysKeyboard } from './SidewaysKeyboard'
import './LoungeNickname.css'

// An optional nickname, only for the Golden Dragon Lounge and the players' group chat.
// Players choose it in the lounge itself or in Settings. Not there while the lounge is switched off for the room.
export function LoungeNickname() {
  const { features } = useRoomFeatures('customer')
  return isOn(features, 'game_lounge') || features.group_chat === true ? <NicknameCard /> : null
}

// The player's nickname: loading it, typing a new one, saving it.
function useNickname() {
  const [saved, setSaved] = useState(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState(null)

  useEffect(() => {
    let alive = true
    requestJson(config.REST_API.Lounge.Nickname, 'customer')
      .then((data) => { if (alive) { setSaved(data); setText(data.nickname) } })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const typed = text.replace(/\s+/g, ' ').trim()

  // Gives back whether it was saved.
  async function save(nickname) {
    if (saving) return false
    setSaving(true)
    setStatus(null)
    try {
      const data = await requestJson(config.REST_API.Lounge.Nickname, 'customer', { method: 'PUT', body: JSON.stringify({ nickname }) })
      setSaved(data)
      setText(data.nickname)
      setStatus({ type: 'success', message: data.nickname ? 'Nickname saved.' : 'Nickname removed. Players see your real name.' })
      return true
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
      return false
    } finally {
      setSaving(false)
    }
  }

  function type(value) {
    setText(value)
    setStatus(null)
  }

  return { saved, text, typed, saving, status, save, type }
}

// Nobody has to choose a nickname: a player who says no does not see the offer again on this device.
const NO_THANKS_KEY = 'p4p_lounge_nickname_no'
function saidNo() {
  try { return localStorage.getItem(NO_THANKS_KEY) === '1' } catch { return false }
}

// Inside the lounge: one line with the name the others see, and a button to choose or change it.
// "turned": we turned the page sideways, so the form comes with its own keyboard, facing the same way.
export function LoungeNicknameBar({ turned = false, onOpen }) {
  const { saved, text, typed, saving, status, save, type } = useNickname()
  const [open, setOpen] = useState(false)
  const [declined, setDeclined] = useState(saidNo)
  if (!saved) return null
  const has = Boolean(saved.nickname)

  async function saveAndClose(nickname) {
    if (await save(nickname)) setOpen(false)
  }

  function submit() {
    if (typed && typed !== saved.nickname) saveAndClose(typed)
  }

  function noThanks() {
    setOpen(false)
    setDeclined(true)
    try { localStorage.setItem(NO_THANKS_KEY, '1') } catch { /* private mode: just this visit */ }
  }

  if (!open) {
    if (!has && declined) return null
    return (
      <div className={`lounge-nick${has ? '' : ' is-offer'}`}>
        <p><span>Others see </span><b>{saved.nickname || saved.realName}</b></p>
        <div>
          <button type="button" className={has ? '' : 'is-new'} onClick={() => { type(saved.nickname); setOpen(true); onOpen?.() }}>
            {has ? 'Change' : 'Add nickname'}
          </button>
          {!has && <button type="button" className="is-plain is-no" onClick={noThanks} aria-label="No thanks, keep my real name">×</button>}
        </div>
      </div>
    )
  }

  const error = status?.type === 'error' && <p className="lounge-nick-error" role="alert">{status.message}</p>
  const hint = !has && !error && <p className="lounge-nick-hint">Optional. You can also add one later in Settings.</p>
  const buttons = (
    // Pressing a button leaves the box active, so the phone's keyboard stays if the name is refused.
    <div onMouseDown={(event) => event.preventDefault()}>
      <button type="submit" className="is-new" disabled={saving || !typed || typed === saved.nickname}>{saving ? 'Saving...' : 'Save'}</button>
      {has && <button type="button" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>}
      <button type="button" className={has ? 'is-plain' : ''} disabled={saving} onClick={() => (has ? saveAndClose('') : noThanks())}>{has ? 'Use my real name' : 'Keep my real name'}</button>
    </div>
  )
  const onSubmit = (event) => { event.preventDefault(); submit() }

  if (turned) {
    return createPortal(
      <form className="lounge-nick is-open is-turned" role="dialog" aria-label="Lounge nickname" onSubmit={onSubmit}>
        <div className="lounge-nick-top">
          <h2>Lounge nickname</h2>
          {error || hint}
          <button type="button" className="lounge-nick-close" disabled={saving} onClick={() => setOpen(false)} aria-label="Close">×</button>
        </div>
        <div className="lounge-nick-line">
          <SidewaysBox text={text} placeholder="Your nickname" label="Nickname" />
          {buttons}
        </div>
        <SidewaysKeyboard value={text} maxLength={saved.maxLength} onChange={type} onDone={submit} onCancel={() => setOpen(false)} />
      </form>,
      document.querySelector('.game-play-page') || document.body,
    )
  }

  return (
    <form className="lounge-nick is-open" onSubmit={onSubmit}>
      <input
        autoFocus
        value={text}
        maxLength={saved.maxLength}
        placeholder="Your nickname"
        aria-label="Lounge nickname"
        autoComplete="off"
        autoCorrect="off"
        spellCheck="false"
        enterKeyHint="done"
        onChange={(event) => type(event.target.value)}
      />
      {error || hint}
      {buttons}
    </form>
  )
}

function NicknameCard() {
  const { saved, text, typed, saving, status, save, type } = useNickname()

  // Players who are not approved yet cannot use the lounge, so nothing to set.
  if (!saved) return null
  const shown = typed || saved.realName

  return (
    <section className="account-settings-card">
      <div className="account-settings-card-title">
        <h2><TilePicture name="chat" />Lounge nickname</h2>
        <p>Optional. Players in the Golden Dragon Lounge and P4P Chat see it instead of your real name. Our staff still see both.</p>
      </div>
      {status && <div className={`status-banner ${status.type}`} role="status">{status.message}</div>}
      <form className="account-settings-form lounge-nickname" onSubmit={(event) => { event.preventDefault(); save(typed) }}>
        <label>
          Nickname
          <input
            value={text}
            maxLength={saved.maxLength}
            placeholder="Leave empty to use your real name"
            autoComplete="off"
            autoCorrect="off"
            spellCheck="false"
            disabled={saving}
            onChange={(event) => type(event.target.value)}
          />
        </label>
        <div className="lounge-nickname-preview">
          <small>Others see</small>
          <span aria-hidden="true">{initials(shown)}</span>
          <b>{shown}</b>
        </div>
        <div className="lounge-nickname-buttons">
          <button className="edit-btn" type="submit" disabled={saving || typed === saved.nickname}>{saving ? 'Saving...' : 'Save nickname'}</button>
          {saved.nickname && <button className="lounge-nickname-remove" type="button" disabled={saving} onClick={() => save('')}>Use my real name</button>}
        </div>
      </form>
    </section>
  )
}

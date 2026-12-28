import { useEffect, useState } from 'react'
import config from '../../config'
import { initials } from '../../initials'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { TilePicture } from './PageTitle'
import './LoungeNickname.css'

// An optional nickname, only for the Golden Dragon Lounge.
// Players choose it in the lounge itself or in Settings. Not there while the lounge is switched off for the room.
export function LoungeNickname() {
  const { features } = useRoomFeatures('customer')
  return isOn(features, 'game_lounge') ? <NicknameCard /> : null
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

// Inside the lounge: one line with the name the others see, and a button to choose or change it.
export function LoungeNicknameBar() {
  const { saved, text, typed, saving, status, save, type } = useNickname()
  const [open, setOpen] = useState(false)
  if (!saved) return null

  async function saveAndClose(nickname) {
    if (await save(nickname)) setOpen(false)
  }

  if (!open) {
    return (
      <div className="lounge-nick">
        <p><span>Others see </span><b>{saved.nickname || saved.realName}</b></p>
        <button type="button" className={saved.nickname ? '' : 'is-new'} onClick={() => { type(saved.nickname); setOpen(true) }}>
          {saved.nickname ? 'Change' : 'Add nickname'}
        </button>
      </div>
    )
  }

  return (
    <form className="lounge-nick is-open" onSubmit={(event) => { event.preventDefault(); if (typed && typed !== saved.nickname) saveAndClose(typed) }}>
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
      {status?.type === 'error' && <p className="lounge-nick-error" role="alert">{status.message}</p>}
      {/* Pressing a button leaves the box active, so the phone's keyboard stays if the name is refused. */}
      <div onMouseDown={(event) => event.preventDefault()}>
        <button type="submit" className="is-new" disabled={saving || !typed || typed === saved.nickname}>{saving ? 'Saving...' : 'Save'}</button>
        <button type="button" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>
        {saved.nickname && <button type="button" className="is-plain" disabled={saving} onClick={() => saveAndClose('')}>Use my real name</button>}
      </div>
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
        <p>Optional. Players in the Golden Dragon Lounge see it instead of your real name. Our staff still see both.</p>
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

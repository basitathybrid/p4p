import { useEffect, useState } from 'react'
import config from '../../config'
import { initials } from '../../initials'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { requestJson } from '../pages/GameCredit'
import { TilePicture } from './PageTitle'
import './LoungeNickname.css'

// Settings: an optional nickname, only for the Golden Dragon Lounge.
// Not there while the lounge is switched off for the room.
export function LoungeNickname() {
  const { features } = useRoomFeatures('customer')
  return isOn(features, 'game_lounge') ? <NicknameCard /> : null
}

function NicknameCard() {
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

  // Players who are not approved yet cannot use the lounge, so nothing to set.
  if (!saved) return null

  const typed = text.replace(/\s+/g, ' ').trim()
  const shown = typed || saved.realName

  async function save(nickname) {
    setSaving(true)
    setStatus(null)
    try {
      const data = await requestJson(config.REST_API.Lounge.Nickname, 'customer', { method: 'PUT', body: JSON.stringify({ nickname }) })
      setSaved(data)
      setText(data.nickname)
      setStatus({ type: 'success', message: data.nickname ? 'Nickname saved.' : 'Nickname removed. Players see your real name.' })
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setSaving(false)
    }
  }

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
            onChange={(event) => { setText(event.target.value); setStatus(null) }}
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

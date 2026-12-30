import { staffToken } from '../../staffRole'
import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, makeLogo } from '../../bannerImage'
import { TilePicture } from './PageTitle'
import { RoomLogo } from './RoomLogo'

function headers(extra = {}) {
  const token = staffToken()
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra }
}

// Master account only: the game room's logo, shown where players choose a game room at sign-in.
export function RoomLogoEditor() {
  const [state, setState] = useState({ loading: true, gameRoomId: null, logo: null })
  const [status, setStatus] = useState({ type: '', message: '' })
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const fileRef = useRef(null)

  async function send(options, message) {
    const response = await fetch(config.REST_API.RoomLogo.Manage, options)
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.message || 'Something went wrong. Please try again.')
    setState({ loading: false, gameRoomId: data.gameRoomId, logo: data.logo })
    if (message) {
      setStatus({ type: 'success', message })
      notifyAuditLogUpdated()
    }
  }

  useEffect(() => {
    send({ headers: headers(), cache: 'no-store' }).catch((error) => {
      setState((previous) => ({ ...previous, loading: false }))
      setStatus({ type: 'error', message: error.message })
    })
  }, [])

  async function run(action) {
    setBusy(true)
    setConfirming(false)
    setStatus({ type: '', message: '' })
    try {
      await action()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  function picked(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    run(async () => {
      const { blob, type } = await makeLogo(file)
      await send({ method: 'PUT', headers: headers({ 'Content-Type': type }), body: blob }, 'Done! Players see your logo when they choose a game room.')
    })
  }

  const { loading, gameRoomId, logo } = state
  const off = loading || busy

  return (
    <section className="hb-panel" aria-labelledby="room-logo-title">
      <header className="hb-head">
        <div>
          <h2 id="room-logo-title">Game room logo</h2>
          <p>Players see it beside your game room&apos;s name when they sign in.</p>
        </div>
      </header>
      <input ref={fileRef} type="file" accept={BANNER_TYPES.join(',')} aria-label="Game room logo file" hidden onChange={picked} />
      <div className="hb-logo">
        <RoomLogo gameRoomId={gameRoomId} version={logo}><TilePicture name="games" className="is-row" /></RoomLogo>
        <span>
          <strong>{logo ? 'Your logo' : 'No logo yet'}</strong>
          <small>{logo ? 'This is what players see' : 'A square picture looks best'}</small>
        </span>
      </div>
      {confirming ? (
        <div className="hb-confirm" role="group" aria-label="Remove the logo?">
          <b>Remove your logo?</b>
          <button type="button" disabled={off} onClick={() => setConfirming(false)}>Keep</button>
          <button type="button" className="is-danger" disabled={off} onClick={() => run(() => send({ method: 'DELETE', headers: headers() }, 'Logo removed. Players see the usual picture again.'))}>Remove</button>
        </div>
      ) : (
        <div className="hb-buttons">
          <button type="button" className="hb-main" disabled={off} onClick={() => fileRef.current?.click()}>{busy ? 'Saving...' : logo ? 'Change logo' : 'Add logo'}</button>
          {logo && <button type="button" className="hb-quiet" disabled={off} onClick={() => setConfirming(true)}>Remove</button>}
        </div>
      )}
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
    </section>
  )
}

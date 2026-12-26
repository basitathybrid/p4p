import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, makeLogo } from '../../bannerImage'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import { RoomLogo } from './RoomLogo'

function headers(extra = {}) {
  const token = localStorage.getItem('p4p_supervisor_token')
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
    <section className="banner-admin card-light room-logo-admin" aria-labelledby="room-logo-title">
      <div className="banner-admin-head">
        <div>
          <h2 id="room-logo-title">Game room logo</h2>
          <p>Players see it beside your game room&apos;s name when they sign in. A square logo looks best.</p>
        </div>
      </div>
      <input ref={fileRef} type="file" accept={BANNER_TYPES.join(',')} aria-label="Game room logo file" hidden onChange={picked} />
      <div className="room-logo-row">
        <div className="room-logo-preview">
          <RoomLogo gameRoomId={gameRoomId} version={logo}><TilePicture name="games" className="is-row" /></RoomLogo>
          <span>
            <strong>{logo ? 'Your logo' : 'No logo yet'}</strong>
            <small>{logo ? 'This is what players see' : 'Players see this picture for now'}</small>
          </span>
        </div>
        <div className="banner-admin-actions">
          {confirming ? (
            <>
              <button type="button" className="is-danger" disabled={off} onClick={() => run(() => send({ method: 'DELETE', headers: headers() }, 'Logo removed. Players see the usual picture again.'))}>Yes, remove</button>
              <button type="button" disabled={off} onClick={() => setConfirming(false)}>Keep</button>
            </>
          ) : (
            <>
              <button type="button" className="is-upload" disabled={off} onClick={() => fileRef.current?.click()}>
                <Icon name="upload" /> {busy ? 'Saving...' : logo ? 'Change logo' : 'Add logo'}
              </button>
              {logo && <button type="button" className="is-danger-outline" disabled={off} onClick={() => setConfirming(true)}>Remove</button>}
            </>
          )}
        </div>
      </div>
      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}
    </section>
  )
}

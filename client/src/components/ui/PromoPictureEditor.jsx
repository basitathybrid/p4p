import { useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, makePromoPicture } from '../../bannerImage'
import { Icon } from './Icon'
import { PromoCard } from './PromoCard'

const HOUR = 3600000

// What players see, with the saved settings. A happy hour that is not planned shows as if it starts soon.
function previewOf(promo) {
  const time = promo.next || { startsAt: new Date(Date.now() + HOUR).toISOString(), endsAt: new Date(Date.now() + 3 * HOUR).toISOString() }
  return { kind: promo.kind, ...promo.rules, ...(promo.kind === 'happy_hour' ? time : {}), picture: promo.picture, placesLeft: promo.rules.players ? Math.max(0, promo.rules.players - (promo.taken || 0)) : null, mine: [] }
}

// Staff choose the picture behind a promo's alert box and see the box as players do.
export function PromoPictureEditor({ promo, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const [preview] = useState(() => previewOf(promo))

  const run = async (work, message) => {
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const { body, type } = await work()
      const response = await fetch(config.REST_API.Promos.Picture(promo.kind), {
        method: body ? 'PUT' : 'DELETE', body,
        headers: { ...(type ? { 'Content-Type': type } : {}), Authorization: `Bearer ${localStorage.getItem('p4p_supervisor_token')}` },
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Something went wrong. Please try again.')
      await onSaved()
      setStatus(message)
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }
  const picked = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) run(async () => { const { blob, type } = await makePromoPicture(file); return { body: blob, type } }, 'Saved. Players see it while the promo is on.')
  }

  return (
    <div className="pm-look">
      <b>Background picture</b>
      <PromoCard promo={{ ...preview, picture: promo.picture }} detailed />
      <input ref={fileRef} type="file" accept={BANNER_TYPES.join(',')} aria-label="Background picture file" hidden onChange={picked} />
      <div className="pm-look-buttons">
        <button type="button" className="gc-btn" disabled={busy} onClick={() => fileRef.current?.click()}><Icon name="upload" /> {busy ? 'Saving…' : promo.picture ? 'Change picture' : 'Add picture'}</button>
        {promo.picture && <button type="button" className="gc-btn is-no" disabled={busy} onClick={() => run(async () => ({}), 'Removed. The box is purple again.')}>Remove</button>}
      </div>
      <small>A wide picture looks best. It is darkened a little so the words stay easy to read.</small>
      {status && <div className="status-banner success" role="status">{status}</div>}
      {error && <p className="gc-error" role="alert">{error}</p>}
    </div>
  )
}

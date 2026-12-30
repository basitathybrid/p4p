import { staffToken } from '../../staffRole'
import { useRef, useState } from 'react'
import config from '../../config'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, makePromoPicture } from '../../bannerImage'
import { previewOf } from '../../promos'
import { Icon } from './Icon'
import { PromoCard } from './PromoCard'

// Staff choose the picture behind a promo's alert box and see the box as players will, with what
// they are typing in the form (`rules`).
export function PromoPictureEditor({ promo, rules, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  const run = async (work, message) => {
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const { body, type } = await work()
      const response = await fetch(config.REST_API.Promos.Picture(promo.kind), {
        method: body ? 'PUT' : 'DELETE', body,
        headers: { ...(type ? { 'Content-Type': type } : {}), Authorization: `Bearer ${staffToken()}` },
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
      <PromoCard promo={previewOf(promo, rules)} detailed />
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

import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'

// Master account only: the banners that slide across the top of the customer home screen.

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

function headers(extra = {}) {
  const token = localStorage.getItem('p4p_supervisor_token')
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra }
}

function SupervisorBanners() {
  const [state, setState] = useState({ loading: true, forbidden: false, error: '', banners: [], maxBanners: 6 })
  const [status, setStatus] = useState({ type: '', message: '' })
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const fileRef = useRef(null)
  const replaceRef = useRef(null)
  const replaceTarget = useRef(null)

  const apply = (data) => setState((previous) => ({ ...previous, loading: false, banners: data.banners, maxBanners: data.maxBanners }))

  const load = useCallback(async () => {
    try {
      const response = await fetch(config.REST_API.Banners.Manage, { headers: headers(), cache: 'no-store' })
      const data = await response.json()
      if (response.status === 403) return setState((previous) => ({ ...previous, loading: false, forbidden: true }))
      if (!response.ok) throw new Error(data.message || 'Unable to load banners.')
      return apply(data)
    } catch (error) {
      return setState((previous) => ({ ...previous, loading: false, error: error.message }))
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function send(url, options, successMessage) {
    setBusy(true)
    setStatus({ type: '', message: '' })
    try {
      const response = await fetch(url, options)
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Something went wrong. Please try again.')
      apply(data)
      setConfirmDelete(null)
      setStatus({ type: 'success', message: successMessage })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  function pickedFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return null
    if (!TYPES.includes(file.type)) { setStatus({ type: 'error', message: 'Choose a JPG, PNG or WebP image.' }); return null }
    if (file.size > MAX_BYTES) { setStatus({ type: 'error', message: 'The image must be 5 MB or smaller.' }); return null }
    return file
  }

  function upload(event) {
    const file = pickedFile(event)
    if (!file) return
    send(config.REST_API.Banners.Manage, { method: 'POST', headers: headers({ 'Content-Type': file.type }), body: file }, 'Banner added. Players see it on their home screen now.')
  }

  function chooseReplacement(banner, index) {
    replaceTarget.current = { id: banner.id, number: index + 1 }
    replaceRef.current?.click()
  }

  function replace(event) {
    const file = pickedFile(event)
    const target = replaceTarget.current
    if (!file || !target) return
    send(config.REST_API.Banners.ReplaceImage(target.id), { method: 'PUT', headers: headers({ 'Content-Type': file.type }), body: file }, `Banner ${target.number} updated. Players see the new image now.`)
  }

  function move(index, step) {
    const ids = state.banners.map((banner) => banner.id)
    const target = index + step
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    send(config.REST_API.Banners.Order, { method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ ids }) }, 'Order saved.')
  }

  function toggle(banner) {
    send(config.REST_API.Banners.ManageItem(banner.id), {
      method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ isActive: !banner.isActive }),
    }, banner.isActive ? 'Banner hidden from players.' : 'Banner shown to players.')
  }

  if (state.loading) return <p role="status">Loading banners...</p>
  if (state.forbidden) {
    return <div className="banner-admin card-light"><p className="banner-admin-note">Only the master account can change the home banners.</p></div>
  }
  if (state.error) return <div className="status-banner error" role="alert">{state.error}</div>

  const { banners, maxBanners } = state
  const full = banners.length >= maxBanners
  const shown = banners.filter((banner) => banner.isActive).length

  return (
    <section className="banner-admin card-light" aria-labelledby="banner-admin-title">
      <div className="banner-admin-head">
        <div>
          <h2 id="banner-admin-title">Home banners</h2>
          <p>They slide across the top of every player&apos;s home screen, one every 5 seconds. {shown} of {banners.length} shown · up to {maxBanners}.</p>
        </div>
        <button type="button" className="banner-admin-add" disabled={busy || full} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> {full ? `${maxBanners} banners (the most)` : 'Add banner'}
        </button>
        <input ref={fileRef} type="file" accept={TYPES.join(',')} hidden onChange={upload} />
        <input ref={replaceRef} type="file" accept={TYPES.join(',')} hidden onChange={replace} />
      </div>
      <p className="banner-admin-tip">Best size: 1200 × 400 pixels (3 to 1). JPG, PNG or WebP, up to 5 MB.</p>
      {full && <p className="banner-admin-full">You have {maxBanners} banners, the most. Use <b>Upload new image</b> on a banner to change it.</p>}

      {status.message && <div className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}

      {banners.length === 0 ? (
        <p className="banner-admin-empty">No banners yet. Players don&apos;t see a banner until you add one.</p>
      ) : (
        <ol className="banner-admin-list">
          {banners.map((banner, index) => (
            <li key={banner.id} className={banner.isActive ? '' : 'is-hidden'}>
              <span className="banner-admin-number">{index + 1}</span>
              <img src={config.REST_API.Banners.Image(banner.id, banner.version)} alt={`Banner ${index + 1}`} />
              <div className="banner-admin-actions">
                <button type="button" className="is-upload" disabled={busy} onClick={() => chooseReplacement(banner, index)}>
                  <Icon name="upload" /> Upload new image
                </button>
                <span className={`banner-admin-state${banner.isActive ? ' is-on' : ''}`}>{banner.isActive ? 'Shown' : 'Hidden'}</span>
                <button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={`Move banner ${index + 1} earlier`}>↑</button>
                <button type="button" disabled={busy || index === banners.length - 1} onClick={() => move(index, 1)} aria-label={`Move banner ${index + 1} later`}>↓</button>
                <button type="button" disabled={busy} onClick={() => toggle(banner)}>{banner.isActive ? 'Hide' : 'Show'}</button>
                {confirmDelete === banner.id ? (
                  <>
                    <button type="button" className="is-danger" disabled={busy}
                      onClick={() => send(config.REST_API.Banners.ManageItem(banner.id), { method: 'DELETE', headers: headers() }, 'Banner deleted.')}>
                      Yes, delete
                    </button>
                    <button type="button" disabled={busy} onClick={() => setConfirmDelete(null)}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="is-danger-outline" disabled={busy} onClick={() => setConfirmDelete(banner.id)}>Delete</button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function SupervisorBannersPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1>Home Banners</h1></div>
      <SupervisorBanners />
    </AppLayout>
  )
}

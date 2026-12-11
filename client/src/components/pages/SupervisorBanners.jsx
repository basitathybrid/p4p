import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, formatBytes, prepareBannerImage } from '../../bannerImage'

// Master account only: the banners that slide across the top of the customer home screen.

const TYPES = BANNER_TYPES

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
  // A picture waiting for "Save": { blob, type, url, width, height, originalBytes, shrunk, target }
  const [pending, setPending] = useState(null)
  const [preparing, setPreparing] = useState(false)
  const [community, setCommunity] = useState({ saved: '', draft: '', max: 40 })
  const [nameStatus, setNameStatus] = useState({ type: '', message: '' })
  const [nameBusy, setNameBusy] = useState(false)

  useEffect(() => () => { if (pending?.url) URL.revokeObjectURL(pending.url) }, [pending])

  const apply = (data) => setState((previous) => ({ ...previous, loading: false, banners: data.banners, maxBanners: data.maxBanners }))

  const load = useCallback(async () => {
    try {
      const response = await fetch(config.REST_API.Banners.Manage, { headers: headers(), cache: 'no-store' })
      const data = await response.json()
      if (response.status === 403) return setState((previous) => ({ ...previous, loading: false, forbidden: true }))
      if (!response.ok) throw new Error(data.message || 'Unable to load banners.')
      setCommunity({ saved: data.communityName || '', draft: data.communityName || '', max: data.maxCommunityName || 40 })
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
      setPending(null)
      setStatus({ type: 'success', message: successMessage })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  // Shrink the picture if needed, then show it as players will see it before saving.
  async function preview(event, target) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setStatus({ type: '', message: '' })
    setPreparing(true)
    try {
      const prepared = await prepareBannerImage(file)
      setPending({ ...prepared, url: URL.createObjectURL(prepared.blob), target })
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setPreparing(false)
    }
  }

  function upload(event) {
    preview(event, null)
  }

  function chooseReplacement(banner, index) {
    replaceTarget.current = { id: banner.id, number: index + 1 }
    replaceRef.current?.click()
  }

  function replace(event) {
    preview(event, replaceTarget.current)
  }

  function savePending() {
    if (!pending) return
    const options = { headers: headers({ 'Content-Type': pending.type }), body: pending.blob }
    if (pending.target) {
      send(config.REST_API.Banners.ReplaceImage(pending.target.id), { method: 'PUT', ...options }, `Banner ${pending.target.number} updated. Players see the new image now.`)
    } else {
      send(config.REST_API.Banners.Manage, { method: 'POST', ...options }, 'Banner added. Players see it on their home screen now.')
    }
  }

  function choosePendingAgain() {
    if (pending?.target) replaceRef.current?.click()
    else fileRef.current?.click()
  }

  async function saveCommunityName(event) {
    event.preventDefault()
    setNameBusy(true)
    setNameStatus({ type: '', message: '' })
    try {
      const response = await fetch(config.REST_API.Banners.CommunityName, {
        method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ name: community.draft }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Unable to save the community name.')
      setCommunity((previous) => ({ ...previous, saved: data.communityName, draft: data.communityName }))
      setNameStatus({ type: 'success', message: data.communityName ? 'Saved. Players see the new name on their home screen now.' : 'Name removed. Players no longer see a community name.' })
      notifyAuditLogUpdated()
    } catch (error) {
      setNameStatus({ type: 'error', message: error.message })
    } finally {
      setNameBusy(false)
    }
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

  const nameChanged = community.draft.trim() !== community.saved

  return (
    <>
    <section className="banner-admin card-light community-name-admin" aria-labelledby="community-name-title">
      <div>
        <h2 id="community-name-title">Community name</h2>
        <p>Shown in bold under the banners on every player&apos;s home screen, with &ldquo;Official Gaming Community&rdquo; beneath it. Leave it empty to show nothing.</p>
      </div>
      <form className="community-name-form" onSubmit={saveCommunityName}>
        <input
          id="community-name-input"
          aria-labelledby="community-name-title"
          type="text"
          value={community.draft}
          maxLength={community.max}
          placeholder="e.g. BamBam Games"
          autoComplete="off"
          onChange={(event) => setCommunity((previous) => ({ ...previous, draft: event.target.value }))}
        />
        <button type="submit" className="banner-admin-add" disabled={nameBusy || !nameChanged}>{nameBusy ? 'Saving...' : 'Save name'}</button>
      </form>
      <p className="community-name-count">{community.draft.length} / {community.max}</p>
      {community.draft.trim() && (
        <div className="community-name-preview" aria-label="Preview of what players will see">
          <div className="cm-community">
            <strong className="cm-community-name">{community.draft.trim()}</strong>
            <span className="cm-community-tag">Official Gaming Community</span>
          </div>
        </div>
      )}
      {nameStatus.message && <div className={`status-banner ${nameStatus.type}`} role={nameStatus.type === 'error' ? 'alert' : 'status'}>{nameStatus.message}</div>}
    </section>
    <section className="banner-admin card-light" aria-labelledby="banner-admin-title">
      <div className="banner-admin-head">
        <div>
          <h2 id="banner-admin-title">Home banners</h2>
          <p>They slide across the top of every player&apos;s home screen, one every 5 seconds. {shown} of {banners.length} shown · up to {maxBanners}.</p>
        </div>
        <button type="button" className="banner-admin-add" disabled={busy || full || preparing} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> {full ? `${maxBanners} banners (the most)` : 'Add banner'}
        </button>
        <input ref={fileRef} type="file" accept={TYPES.join(',')} hidden onChange={upload} />
        <input ref={replaceRef} type="file" accept={TYPES.join(',')} hidden onChange={replace} />
      </div>
      <p className="banner-admin-tip">Best shape: 3 times wider than tall, e.g. 1200 × 400. JPG, PNG or WebP. Big pictures are shrunk for you.</p>
      {preparing && <p className="banner-admin-tip" role="status">Getting the picture ready...</p>}

      {pending && (
        <div className="banner-preview" role="region" aria-labelledby="banner-preview-title">
          <h3 id="banner-preview-title">{pending.target ? `New image for banner ${pending.target.number}` : 'New banner'}: what players will see</h3>
          <div className="banner-preview-frame"><img src={pending.url} alt="Preview of the banner as players will see it" /></div>
          <p className="banner-preview-info">
            {pending.width} × {pending.height} pixels · {formatBytes(pending.blob.size)}
            {pending.shrunk && ` (shrunk from ${formatBytes(pending.originalBytes)})`}
          </p>
          {Math.abs(pending.width / pending.height - 3) > 0.35 && (
            <p className="banner-preview-warn">This picture isn&apos;t 3 times wider than tall, so its {pending.width / pending.height < 3 ? 'top and bottom' : 'sides'} are trimmed, as shown above. Check that nothing important is cut off.</p>
          )}
          <div className="banner-preview-actions">
            <button type="button" className="banner-admin-add" disabled={busy} onClick={savePending}>{busy ? 'Saving...' : 'Save banner'}</button>
            <button type="button" className="banner-preview-secondary" disabled={busy} onClick={choosePendingAgain}>Choose another picture</button>
            <button type="button" className="banner-preview-secondary" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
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
    </>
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

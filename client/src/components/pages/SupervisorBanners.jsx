import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { BANNER_TYPES, makeCover, openBannerImage } from '../../bannerImage'
import { CoverPhotoEditor } from '../ui/CoverPhotoEditor'
import { StaffTitle } from '../ui/PageTitle'
import { RoomLogoEditor } from '../ui/RoomLogoEditor'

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
  const statusRef = useRef(null)
  // A photo being placed: { file, image, width, height, target }
  const [pending, setPending] = useState(null)
  const [pendingError, setPendingError] = useState('')
  const [dropping, setDropping] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [community, setCommunity] = useState({ saved: '', draft: '', max: 40 })
  const [nameStatus, setNameStatus] = useState({ type: '', message: '' })
  const [nameBusy, setNameBusy] = useState(false)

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

  // The list is long on a phone: bring "Done!" (or what went wrong) into view.
  useEffect(() => {
    if (status.message) statusRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [status])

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
      setPendingError(error.message)
    } finally {
      setBusy(false)
    }
  }

  // Open the photo, then let the person place it before it goes live.
  async function openPhoto(file, target) {
    if (!file) return
    setStatus({ type: '', message: '' })
    setPendingError('')
    setPreparing(true)
    try {
      setPending({ ...(await openBannerImage(file)), target })
    } catch (error) {
      if (pending) setPendingError(error.message)
      else setStatus({ type: 'error', message: error.message })
    } finally {
      setPreparing(false)
    }
  }

  function picked(event, target) {
    const file = event.target.files?.[0]
    event.target.value = ''
    openPhoto(file, target)
  }

  function chooseReplacement(banner, index) {
    replaceTarget.current = { id: banner.id, number: index + 1 }
    replaceRef.current?.click()
  }

  function drop(event) {
    event.preventDefault()
    setDropping(false)
    if (!busy && !preparing) openPhoto(event.dataTransfer.files?.[0], null)
  }

  async function savePending(view) {
    if (!pending) return
    setBusy(true)
    setPendingError('')
    let cover
    try {
      cover = await makeCover(pending, view)
    } catch (error) {
      setPendingError(error.message)
      setBusy(false)
      return
    }
    const options = { headers: headers({ 'Content-Type': cover.type }), body: cover.blob }
    if (pending.target) {
      await send(config.REST_API.Banners.ReplaceImage(pending.target.id), { method: 'PUT', ...options }, `Done! Photo ${pending.target.number} is changed. Players see it now.`)
    } else {
      await send(config.REST_API.Banners.Manage, { method: 'POST', ...options }, 'Done! Your photo is added. Players see it now.')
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
    }, banner.isActive ? 'Photo hidden from players.' : 'Players see this photo now.')
  }

  if (state.loading) return <p role="status">Loading banners...</p>
  if (state.forbidden) {
    return <div className="banner-admin card-light"><p className="banner-admin-note">Only the master account can change the home banners.</p></div>
  }
  if (state.error) return <div className="status-banner error" role="alert">{state.error}</div>

  const { banners, maxBanners } = state
  const full = banners.length >= maxBanners

  const nameChanged = community.draft.trim() !== community.saved

  return (
    <>
    <RoomLogoEditor />
    <section className="banner-admin card-light" aria-labelledby="banner-admin-title">
      <div className="banner-admin-head">
        <div>
          <h2 id="banner-admin-title">Cover photos</h2>
          <p>These photos slide across the top of every player&apos;s home page. Any photo works.</p>
        </div>
      </div>
      <input ref={fileRef} type="file" accept={TYPES.join(',')} hidden onChange={(event) => picked(event, null)} />
      <input ref={replaceRef} type="file" accept={TYPES.join(',')} hidden onChange={(event) => picked(event, replaceTarget.current)} />

      {full ? (
        <p className="banner-admin-full">You have {maxBanners} photos, which is the most. To use a new one, tap <b>Change photo</b> on any photo below.</p>
      ) : (
        <button
          type="button"
          className={`cover-drop${dropping ? ' is-over' : ''}`}
          disabled={busy || preparing}
          onClick={() => fileRef.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDropping(true) }}
          onDragLeave={() => setDropping(false)}
          onDrop={drop}
        >
          <Icon name="upload" />
          <strong>{preparing ? 'Opening your photo...' : 'Add a photo'}</strong>
          <span className="cover-drop-touch">Tap here and pick a photo</span>
          <span className="cover-drop-mouse">Click here to pick a photo, or drag one into this box</span>
        </button>
      )}

      {pending && (
        <CoverPhotoEditor
          key={`${pending.file.name}-${pending.file.size}-${pending.file.lastModified}`}
          photo={pending}
          title={pending.target ? `Change photo ${pending.target.number}` : 'Add a photo'}
          busy={busy || preparing}
          error={pendingError}
          onSave={savePending}
          onChooseAgain={choosePendingAgain}
          onCancel={() => { setPending(null); setPendingError('') }}
        />
      )}

      {status.message && <div ref={statusRef} className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}

      {banners.length === 0 ? (
        <p className="banner-admin-empty">No photos yet. Add your first one above.</p>
      ) : (
        <ol className="banner-admin-list">
          {banners.map((banner, index) => (
            <li key={banner.id} className={banner.isActive ? '' : 'is-hidden'}>
              <span className="banner-admin-number">{index + 1}</span>
              <button type="button" className="cover-photo-button" disabled={busy || preparing} onClick={() => chooseReplacement(banner, index)} aria-label={`Change photo ${index + 1}`}>
                <img src={config.REST_API.Banners.Image(banner.id, banner.version)} alt="" />
              </button>
              <div className="banner-admin-actions">
                <button type="button" className="is-upload" disabled={busy || preparing} onClick={() => chooseReplacement(banner, index)}>
                  <Icon name="upload" /> Change photo
                </button>
                <span className={`banner-admin-state${banner.isActive ? ' is-on' : ''}`}>{banner.isActive ? 'Players see this' : 'Hidden'}</span>
                <button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={`Move photo ${index + 1} up`}>↑ Up</button>
                <button type="button" disabled={busy || index === banners.length - 1} onClick={() => move(index, 1)} aria-label={`Move photo ${index + 1} down`}>↓ Down</button>
                <button type="button" disabled={busy} onClick={() => toggle(banner)}>{banner.isActive ? 'Hide' : 'Show'}</button>
                {confirmDelete === banner.id ? (
                  <>
                    <button type="button" className="is-danger" disabled={busy}
                      onClick={() => send(config.REST_API.Banners.ManageItem(banner.id), { method: 'DELETE', headers: headers() }, 'Photo deleted.')}>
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
    <section className="banner-admin card-light community-name-admin" aria-labelledby="community-name-title">
      <div>
        <h2 id="community-name-title">Community name</h2>
        <p>Shown in bold under the cover photos on every player&apos;s home screen, with &ldquo;Official Gaming Community&rdquo; beneath it. Leave it empty to show nothing.</p>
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
    </>
  )
}

export function SupervisorBannersPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="banners">Home Banners</StaffTitle></div>
      <SupervisorBanners />
    </AppLayout>
  )
}

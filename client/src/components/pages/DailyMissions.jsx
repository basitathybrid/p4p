import { useEffect, useMemo, useState } from 'react'
import { AppLayout } from '../layout/AppLayout'
import { GlobalLoader } from '../ui/GlobalLoader'
import { useRemembered } from '../../useRemembered'
import { Icon } from '../ui/Icon'
import config from '../../config'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { ViewOnlyNote } from '../ui/MasterOnly'
import { compareMissions, missionStatus, streakCardLine } from '../../missionDisplay'
import { MissionIcon, MissionTitle } from '../ui/MissionIcon'
import { PageTitle, StaffTitle } from '../ui/PageTitle'
import { BonusNotice } from '../ui/BonusRules'
import { SettingSuggestions } from '../ui/SettingSuggestions'
import { useRefreshes } from '../../live'

function MissionProgress({ mission }) {
  const percent = Math.min(100, (mission.progress / mission.target) * 100)
  return (
    <div className="mission-progress">
      <div className="mission-progress-label">
        <span>{mission.progress} of {mission.target} complete</span>
        <strong>{Math.round(percent)}%</strong>
      </div>
      <div className="mission-progress-track"><span style={{ width: `${percent}%` }} /></div>
    </div>
  )
}

function CustomerMissions() {
  // The same answer the home page uses, so the missions are there at once.
  const [data, setData] = useRemembered('missions')
  const [missionError, setMissionError] = useState('')
  const refreshes = useRefreshes()

  useEffect(() => {
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')

    fetch(config.REST_API.Customer.Missions, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.message || 'Unable to load daily missions.')
        setData(data || {})
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setMissionError(error.message)
      })

    return () => controller.abort()
  }, [setData, refreshes])

  const loading = !data && !missionError
  const missions = data?.missions || []
  const streakInfo = {
    loginStreak: Number(data?.loginStreak) || 0,
    loggedInToday: Boolean(data?.loggedInToday),
    hasLoginHistory: Boolean(data?.hasLoginHistory),
  }
  const sortedMissions = useMemo(() => [...(data?.missions || [])].sort(compareMissions), [data])

  return (
    <div className="missions-page">
      <PageTitle picture="missions" title="Daily Missions" note="Complete today's missions and earn more points!" />
      <BonusNotice />
      <div className="mission-list-header"><h2>Today&apos;s missions</h2><span>Missions reset daily at 5 AM ET. Deposits usually count within a few minutes.</span></div>
      <section className="mission-card-grid">
        {loading && <GlobalLoader message="Loading daily missions..." />}
        {missionError && !data && <p className="mission-api-message" role="alert">{missionError}</p>}
        {!loading && !missionError && missions.length === 0 && (
          <div className="panel-card mission-card">
            <div className="mission-card-copy">
              <div className="mission-card-title"><h3>No active missions</h3></div>
              <p>Check back later for new daily mission opportunities.</p>
            </div>
          </div>
        )}
        {sortedMissions.map((mission) => (
          <div className={`mission-card panel-card${mission.link ? ' has-mission-link' : ''}`} key={mission.id}>
            <MissionIcon mission={mission} className="mission-card-icon" />
            <div className="mission-card-copy"><div className="mission-card-title"><MissionTitle mission={mission} /></div><p>{mission.description}</p></div>
            <MissionProgress mission={mission} />
            {streakCardLine(mission, streakInfo) && <p className="mission-streak-line">{streakCardLine(mission, streakInfo)}</p>}
            <div className="mission-card-footer"><span><Icon name="gift" /> {mission.reward}</span><strong>{mission.completed ? 'Points earned' : missionStatus(mission, 'In progress')}</strong></div>
          </div>
        ))}
      </section>
    </div>
  )
}

// Staff (basic users) and supervisors without master access get the same list read only: no add, edit, delete or on/off switch.
function SupervisorMissions({ readOnly = false }) {
  const [missions, setMissions] = useState([])
  const viewOnly = !useIsMasterSupervisor(!readOnly)
  const [editingMission, setEditingMission] = useState(null)
  const [missionFormOpen, setMissionFormOpen] = useState(false)
  const [missionSearch, setMissionSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [updatingMissionId, setUpdatingMissionId] = useState(null)
  const [missionError, setMissionError] = useState('')
  const [missionNotice, setMissionNotice] = useState('')
  const [deletingMission, setDeletingMission] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [missionForm, setMissionForm] = useState({ title: '', missionType: 'Transaction Count', target: '1', reward: '', status: 'Active' })

  useEffect(() => {
    const controller = new AbortController()
    const token = window.localStorage.getItem(readOnly ? 'p4p_basic_token' : 'p4p_supervisor_token')

    fetch(config.REST_API.Supervisor.Missions, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.message || 'Unable to load daily missions.')
        setMissions(data?.missions || [])
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setMissionError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [readOnly])

  const toggleStatus = async (mission) => {
    setMissionError('')
    setUpdatingMissionId(mission.id)
    try {
      const token = window.localStorage.getItem('p4p_supervisor_token')
      const response = await fetch(`${config.REST_API.Supervisor.Missions}/${mission.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: mission.status === 'Active' ? 'Inactive' : 'Active' }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to update mission status.')
      setMissions((current) => current.map((item) => item.id === mission.id ? data.mission : item))
    } catch (error) {
      setMissionError(error.message)
    } finally {
      setUpdatingMissionId(null)
    }
  }
  const askToDelete = (mission) => {
    setDeleteError('')
    setMissionNotice('')
    setMissionFormOpen(false)
    setEditingMission(null)
    setDeletingMission(mission)
  }
  const closeDeleteDialog = () => {
    if (!deleting) setDeletingMission(null)
  }
  const deleteMission = async () => {
    const mission = deletingMission
    if (!mission) return
    setDeleteError('')
    setDeleting(true)
    try {
      const token = window.localStorage.getItem('p4p_supervisor_token')
      const response = await fetch(`${config.REST_API.Supervisor.Missions}/${mission.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await response.json().catch(() => null)
      // Already gone (for example deleted in another tab): just take it off the list.
      if (!response.ok && response.status !== 404) throw new Error(data?.message || 'Unable to delete daily mission.')
      setMissions((current) => current.filter((item) => item.id !== mission.id))
      setMissionNotice(`"${mission.title}" was deleted.`)
      setDeletingMission(null)
    } catch (error) {
      setDeleteError(error.message)
    } finally {
      setDeleting(false)
    }
  }
  const openMissionForm = (mission = null) => {
    setMissionNotice('')
    setEditingMission(mission)
    setMissionFormOpen(true)
    setMissionForm(mission
      ? { title: mission.title, missionType: mission.missionType || 'Transaction Count', target: String(mission.target), reward: mission.reward.replace(' points', ''), status: mission.status }
      : { title: '', missionType: 'Transaction Count', target: '1', reward: '', status: 'Active' })
  }
  const closeMissionForm = () => {
    setEditingMission(null)
    setMissionFormOpen(false)
  }
  const handleMissionFormChange = (event) => {
    const { name, value } = event.target
    // Number boxes keep what is typed as text: an emptied box stays empty instead of
    // snapping back to 0 (which turned "7" into "07"), and only whole numbers go in.
    const cleaned = name === 'target' || name === 'reward' ? value.replace(/\D/g, '').replace(/^0+(?=\d)/, '') : value
    setMissionForm((current) => ({ ...current, [name]: cleaned }))
  }
  const saveMission = async (event) => {
    event.preventDefault()
    setMissionError('')
    if (!(Number(missionForm.target) >= 1)) {
      setMissionError(`Enter how many ${missionForm.missionType === 'Login Streak' ? 'days' : 'transactions'} are needed (1 or more).`)
      return
    }
    if (String(missionForm.reward).trim() === '') {
      setMissionError('Enter the reward points.')
      return
    }
    setSaving(true)
    const payload = {
      title: missionForm.title.trim(),
      missionType: missionForm.missionType,
      target: Number(missionForm.target),
      rewardPoints: Number(missionForm.reward),
      status: missionForm.status,
    }
    try {
      const token = window.localStorage.getItem('p4p_supervisor_token')
      const response = await fetch(
        editingMission
          ? `${config.REST_API.Supervisor.Missions}/${editingMission.id}`
          : config.REST_API.Supervisor.Missions,
        {
          method: editingMission ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        },
      )
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.message || 'Unable to save daily mission.')

      if (editingMission) {
        setMissions((current) => current.map((mission) => mission.id === editingMission.id ? data.mission : mission))
      } else {
        setMissions((current) => [...current, data.mission])
      }
      closeMissionForm()
    } catch (error) {
      setMissionError(error.message)
    } finally {
      setSaving(false)
    }
  }

  const filteredMissions = useMemo(() => {
    const normalizedSearch = missionSearch.trim().toLowerCase()
    return missions
      .filter((mission) => (
        !normalizedSearch
        || mission.title.toLowerCase().includes(normalizedSearch)
        || mission.description.toLowerCase().includes(normalizedSearch)
        || mission.status.toLowerCase().includes(normalizedSearch)
      ))
      .sort(compareMissions)
  }, [missionSearch, missions])

  return (
    <div className="missions-page supervisor-missions-page">
      <section className="missions-header supervisor-missions-header">
        <div><StaffTitle picture="missions">Daily Missions</StaffTitle><p>{viewOnly ? 'The daily missions customers can complete right now.' : 'Configure and manage daily missions for your customers.'}</p></div>
        {!viewOnly && <button type="button" className="mission-primary-button" onClick={() => openMissionForm()}><Icon name="plus" /> Add New Mission</button>}
      </section>
      {viewOnly && <ViewOnlyNote />}
      {missionError && <p className="mission-api-message" role="alert">{missionError}</p>}
      {missionNotice && <p className="mission-api-message mission-api-notice" role="status">{missionNotice}</p>}
      <div className="mission-list-header"><div className="mission-filter"><Icon name="search" /><input aria-label="Search missions" placeholder="Search missions" value={missionSearch} onChange={(event) => setMissionSearch(event.target.value)} /></div></div>
      <section className={`panel-card mission-admin-table ${viewOnly ? 'is-read-only' : ''}`}>
        <div className="mission-admin-table-head"><span>Mission Name</span><span>Requirements</span><span>Reward Points</span><span>Status</span>{!viewOnly && <span>Actions</span>}</div>
        {loading && <div className="mission-admin-row"><span role="status">Loading daily missions...</span></div>}
        {!loading && filteredMissions.map((mission) => (
          <div className="mission-admin-row" key={mission.id}>
            <div className="mission-admin-name"><MissionIcon mission={mission} className="mission-card-icon" /><div><strong>{mission.title}</strong></div></div>
            <div className="mission-admin-meta">
              <span>{mission.target} {mission.missionType === 'Login Streak' ? (Number(mission.target) === 1 ? 'day' : 'days') : (Number(mission.target) === 1 ? 'transaction' : 'transactions')}</span><strong>{mission.reward}</strong>
            </div>
            {viewOnly ? (
              <span className={`mission-status-text ${mission.status === 'Active' ? 'active' : ''}`}>{mission.status}</span>
            ) : <>
            <button type="button" className={`mission-status-toggle ${mission.status === 'Active' ? 'active' : ''}`} aria-pressed={mission.status === 'Active'} aria-label={`${mission.status === 'Active' ? 'Deactivate' : 'Activate'} ${mission.title}`} disabled={updatingMissionId === mission.id} onClick={() => toggleStatus(mission)}>
              <span />
            </button>
            <div className="mission-row-actions">
              <button type="button" className="mission-row-action" onClick={() => openMissionForm(mission)} aria-label={`Edit ${mission.title}`}>Edit</button>
              <button type="button" className="mission-row-action mission-row-delete" onClick={() => askToDelete(mission)} aria-label={`Delete ${mission.title}`}>Delete</button>
            </div>
            </>}
          </div>
        ))}
        {!loading && !missionError && filteredMissions.length === 0 && (
          <div className="mission-admin-row">
            <span>No missions found.</span>
          </div>
        )}
      </section>
      {missionFormOpen && (
        <div className="modal-overlay" onClick={closeMissionForm}>
          <div className="modal-card mission-form-modal" role="dialog" aria-modal="true" aria-labelledby="mission-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3 id="mission-form-title">{editingMission ? 'Edit Mission' : 'Add New Mission'}</h3>
              <button type="button" className="modal-close" aria-label="Close" onClick={closeMissionForm}><Icon name="x" /></button>
            </div>
            <form className="mission-form" onSubmit={saveMission}>
              {missionError && <p className="mission-api-message" role="alert">{missionError}</p>}
              {!editingMission && <SettingSuggestions kind="missions" draft={missionForm} onChoose={(values) => setMissionForm((current) => ({ ...current, ...values }))} />}
              <label>Mission Name<input name="title" value={missionForm.title} onChange={handleMissionFormChange} placeholder="e.g. Play 3 Games" required /></label>
              <label>Mission Type<select name="missionType" value={missionForm.missionType} onChange={handleMissionFormChange} disabled={Boolean(editingMission)}><option>Transaction Count</option><option>Login Streak</option></select></label>
              <div className="mission-form-row">
                <label>Requirement<span className="mission-number-with-unit"><input name="target" type="text" inputMode="numeric" autoComplete="off" value={missionForm.target} onChange={handleMissionFormChange} disabled={Boolean(editingMission)} required /><span>{missionForm.missionType === 'Login Streak' ? 'days' : 'transactions'}</span></span></label>
                <label>Reward points<input name="reward" type="text" inputMode="numeric" autoComplete="off" value={missionForm.reward} onChange={handleMissionFormChange} placeholder="250" required /></label>
              </div>
              {editingMission && (
                <p className="mission-form-locked-note"><Icon name="lock" /> Type and requirement can't be changed after a mission is created, so customers' rewards always match. To change them, add a new mission and turn this one off.</p>
              )}
              <div className="mission-form-status-row"><span>Status</span><button type="button" className={`mission-status-toggle ${missionForm.status === 'Active' ? 'active' : ''}`} aria-pressed={missionForm.status === 'Active'} onClick={() => setMissionForm((current) => ({ ...current, status: current.status === 'Active' ? 'Inactive' : 'Active' }))}><span /></button><strong>{missionForm.status}</strong>
              </div>
              <div className="mission-form-actions">
                {editingMission && (
                  <button type="button" className="mission-form-delete" onClick={() => askToDelete(editingMission)}>Delete</button>
                )}
                <button type="button" className="mission-form-cancel" onClick={closeMissionForm}>Cancel</button>
                <button type="submit" className="mission-primary-button" disabled={saving}>{saving ? 'Saving...' : editingMission ? 'Save Changes' : 'Add Mission'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {deletingMission && (
        <div className="modal-overlay" onClick={closeDeleteDialog}>
          <div className="modal-card mission-form-modal mission-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="mission-delete-title" aria-describedby="mission-delete-text" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3 id="mission-delete-title">Delete mission?</h3>
              <button type="button" className="modal-close" aria-label="Close" onClick={closeDeleteDialog} disabled={deleting}><Icon name="x" /></button>
            </div>
            <div className="mission-form">
              <p id="mission-delete-text" className="mission-delete-text">
                <strong>{deletingMission.title}</strong> ({deletingMission.target} {deletingMission.missionType === 'Login Streak' ? 'days' : 'transactions'}, {deletingMission.reward}) will be removed. Players will stop seeing it and can't earn it any more. Points players already earned from it are kept.
              </p>
              <p className="mission-delete-hint">To pause a mission for a while instead, turn it off with its status switch.</p>
              {deleteError && <p className="mission-api-message" role="alert">{deleteError}</p>}
              <div className="mission-form-actions">
                <button type="button" className="mission-form-cancel" onClick={closeDeleteDialog} disabled={deleting}>Cancel</button>
                <button type="button" className="mission-danger-button" onClick={deleteMission} disabled={deleting}>{deleting ? 'Deleting...' : 'Delete mission'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function CustomerMissionsPage() {
  return <AppLayout route="customer"><CustomerMissions /></AppLayout>
}

export function SupervisorMissionsPage() {
  return <AppLayout route="supervisor"><SupervisorMissions /></AppLayout>
}

export function BasicMissionsPage() {
  return <AppLayout route="basic"><SupervisorMissions readOnly /></AppLayout>
}

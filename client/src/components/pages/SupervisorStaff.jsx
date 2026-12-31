import { useCallback, useEffect, useRef, useState } from 'react'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { AREA_GROUPS, STAFF_AREAS, accessText, isUsualAccess, toggleArea } from '../../staffAccess'
import { copyText } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import { RoomLinkBox } from '../ui/RoomLinkBox'
import './SupervisorStaff.css'
import { StaffTitle } from '../ui/PageTitle'

// The room's master supervisor adds and manages the room's own staff. The server decides the
// room from the master's sign-in, so a new account always belongs to this room. A grandmaster
// (over every room) also chooses here who is a master of the open room.

function token() {
  return window.localStorage.getItem('p4p_supervisor_token')
}

async function send(url, method, body) {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data
}

const ROLE_NAMES = { supervisor: 'Supervisor', basic: 'Basic user' }
const roleName = (person) => (person.messengerOnly ? 'Messenger only' : ROLE_NAMES[person.role])
const LOGIN_PAGES = { supervisor: '/supervisorlogin', basic: '/basicuserlogin' }
const EMPTY = { role: 'basic', name: '', username: '', email: '' }

// Shown once after adding someone or resetting a password, to pass on privately.
function PasswordNotice({ notice, onDone }) {
  const link = `${window.location.origin}${LOGIN_PAGES[notice.role]}`
  const box = useRef(null)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(setCopied, 2500, '')
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    try {
      await copyText(`Sign-in page: ${link}\nUsername: ${notice.username}\nTemporary password: ${notice.password}`)
      setCopied('done')
    } catch { setCopied('failed') }
  }
  // It opens above the list, out of sight of the button that was pressed further down.
  useEffect(() => { box.current?.scrollIntoView({ block: 'center' }) }, [notice])
  return (
    <section className="staff-notice" aria-live="polite" ref={box}>
      <h2>{notice.title}</h2>
      <p>Give these to {notice.name} privately. The password is shown only now; they can change it in Account Settings.</p>
      <dl>
        <dt>Sign-in page</dt><dd><code>{link}</code></dd>
        <dt>Username</dt><dd><code>{notice.username}</code></dd>
        <dt>Temporary password</dt><dd><code>{notice.password}</code></dd>
      </dl>
      <div className="staff-notice-buttons">
        <button type="button" className="primary-btn" onClick={copy}>
          <Icon name={copied === 'done' ? 'check' : 'copy'} />
          <span role="status">{copied === 'done' ? 'Copied' : copied === 'failed' ? 'Hold the text to copy' : 'Copy all'}</span>
        </button>
        <button type="button" className="secondary-btn" onClick={onDone}>Done</button>
      </div>
    </section>
  )
}

function AddStaffForm({ canSetMaster, onAdded }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const data = await send(config.REST_API.Staff.List, 'POST', form)
      onAdded(data.staff, data.temporaryPassword)
      setForm(EMPTY)
      setOpen(false)
      notifyAuditLogUpdated()
    } catch (addError) {
      setError(addError.message)
    } finally {
      setSaving(false)
    }
  }

  if (!open) return <button type="button" className="primary-btn staff-add-open" onClick={() => setOpen(true)}>Add a staff member</button>

  return (
    <form className="staff-add" onSubmit={submit} noValidate>
      <h2>Add a staff member</h2>
      {error && <p className="status-banner error" role="alert">{error}</p>}
      <fieldset className="staff-role-choice">
        <legend>Type of account</legend>
        <label>
          <input type="radio" name="role" value="basic" checked={form.role === 'basic'} onChange={change} />
          <span><b>Basic user</b><small>Staff dashboard: ID checks, birthday freeplay, game credit settings</small></span>
        </label>
        <label>
          <input type="radio" name="role" value="messenger" checked={form.role === 'messenger'} onChange={change} />
          <span><b>Messenger only</b><small>Answers players in the support chat, and can open nothing else</small></span>
        </label>
        <label>
          <input type="radio" name="role" value="supervisor" checked={form.role === 'supervisor'} onChange={change} />
          <span><b>Supervisor</b><small>Full supervisor dashboard for this room, without master settings</small></span>
        </label>
        {canSetMaster && (
          <label>
            <input type="radio" name="role" value="master" checked={form.role === 'master'} onChange={change} />
            <span><b>Master</b><small>Full control of this game room only: promos, bonuses, settings and staff</small></span>
          </label>
        )}
      </fieldset>
      <div className="staff-add-fields">
        <label>Full name<input name="name" value={form.name} onChange={change} maxLength={255} autoComplete="off" required /></label>
        <label>Username<input name="username" value={form.username} onChange={change} maxLength={100} autoComplete="off" required /></label>
        <label>Email<input type="email" name="email" value={form.email} onChange={change} maxLength={255} autoComplete="off" required /></label>
      </div>
      <div className="staff-add-actions">
        <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Adding...' : 'Add staff member'}</button>
        <button type="button" className="secondary-btn" disabled={saving} onClick={() => { setOpen(false); setError('') }}>Cancel</button>
      </div>
    </form>
  )
}

// Which pages this basic user can open. Home and Settings are always there.
function AccessForm({ person, busy, onSave, onClose }) {
  const [chosen, setChosen] = useState(person.access)
  const all = chosen.length === STAFF_AREAS.length
  return (
    <form className="staff-access" aria-label={`Access for ${person.name}`} onSubmit={(event) => { event.preventDefault(); onSave(person, chosen) }}>
      <div className="staff-access-head">
        <b>What {person.name} can open</b>
        <button type="button" onClick={() => setChosen(all ? [] : STAFF_AREAS.map((area) => area.id))}>{all ? 'Clear all' : 'Choose all'}</button>
      </div>
      <p className="staff-access-note">They can do everything on the pages you tick, as you can. You are responsible for it; the Audit Logs show their name.</p>
      {AREA_GROUPS.map((group) => (
        <fieldset key={group} className="staff-access-group">
          <legend>{group}</legend>
          <div className="staff-access-list">
            {STAFF_AREAS.filter((area) => area.group === group).map((area) => (
              <label key={area.id}>
                <input type="checkbox" checked={chosen.includes(area.id)} disabled={busy} onChange={() => setChosen((current) => toggleArea(current, area.id))} />
                <span><b>{area.label}</b><small>{area.note}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {!chosen.length && <p className="staff-access-none">Choose at least one. To stop someone completely, use Switch off.</p>}
      <div className="staff-add-actions">
        <button type="submit" className="primary-btn" disabled={busy || !chosen.length}>Save access</button>
        <button type="button" className="secondary-btn" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

// A grandmaster: the other game rooms whose messages and Game Credit requests this supervisor also handles.
function RoomsForm({ person, rooms, busy, onSave, onClose }) {
  const [chosen, setChosen] = useState(person.rooms || [])
  const toggle = (id) => setChosen((now) => (now.includes(id) ? now.filter((item) => item !== id) : [...now, id]))
  return (
    <form className="staff-access" aria-label={`Gamerooms of ${person.name}`} onSubmit={(event) => { event.preventDefault(); onSave(person, chosen) }}>
      <div className="staff-access-head"><b>Gamerooms {person.name} also helps in</b></div>
      <p className="staff-access-note">In the rooms you tick they answer the messages and complete Game Credit requests, all from this one account. Nothing else of those rooms opens for them.</p>
      <div className="staff-access-list">
        {rooms.map((room) => (
          <label key={room.id}>
            <input type="checkbox" checked={chosen.includes(room.id)} disabled={busy} onChange={() => toggle(room.id)} />
            <span><b>{room.name}</b></span>
          </label>
        ))}
      </div>
      <div className="staff-add-actions">
        <button type="submit" className="primary-btn" disabled={busy}>Save gamerooms</button>
        <button type="button" className="secondary-btn" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

// One of the small buttons on a person's card. tone: '' or 'danger'.
function RowButton({ icon, tone = '', children, ...rest }) {
  return <button type="button" className={`staff-btn${tone ? ` is-${tone}` : ''}`} {...rest}><Icon name={icon} />{children}</button>
}

function StaffRow({ person, busy, canSetMaster, otherRooms, onReset, onSwitch, onDelete, onMaster, onAccess, onRooms }) {
  const [editing, setEditing] = useState(false)
  const [choosingRooms, setChoosingRooms] = useState(false)
  const canHelpElsewhere = canSetMaster && otherRooms.length > 0 && person.role === 'supervisor' && person.isActive && !person.isGrandmaster
  const helpsIn = canHelpElsewhere ? otherRooms.filter((room) => person.rooms?.includes(room.id)) : []
  const limited = person.role === 'basic' && !person.messengerOnly && !isUsualAccess(person.access)
  const locked = person.isMaster || person.isGrandmaster
  return (
    <li className={`staff-row${person.isActive ? '' : ' is-off'}`}>
      <div className="staff-person">
        <b>
          {person.name}
          {(person.isMaster || person.isGrandmaster) && <span className="master-badge">{person.isGrandmaster ? 'Grandmaster' : 'Master'}</span>}
          {person.isYou && <span className="staff-you">You</span>}
        </b>
        <small>{person.username} · {person.email}</small>
        {limited && <small className="staff-access-line">Can open: {accessText(person.access)}</small>}
        {helpsIn.length > 0 && <small className="staff-access-line">Also helps in: {helpsIn.map((room) => room.name).join(', ')}</small>}
      </div>
      <span className={`staff-role staff-role-${person.role}`}>{roleName(person)}</span>
      <span className={`staff-state${person.isActive ? '' : ' is-off'}`}>{person.isActive ? 'On' : 'Switched off'}</span>
      <div className="staff-actions">
        {canHelpElsewhere && <RowButton icon="layers" disabled={busy} aria-expanded={choosingRooms} onClick={() => setChoosingRooms(!choosingRooms)}>Gamerooms</RowButton>}
        {locked ? (
          <>
            {person.isYou && <small className="staff-locked">Change your password in Account Settings</small>}
            {canSetMaster && !person.isGrandmaster
              ? <RowButton icon="crown" tone="danger" disabled={busy} onClick={() => onMaster(person, false)}>Remove master</RowButton>
              : !person.isYou && <small className="staff-locked">{person.isGrandmaster ? 'Controls every game room' : 'Master account'}</small>}
          </>
        ) : (
          <>
            {canSetMaster && person.role === 'supervisor' && person.isActive && (
              <RowButton icon="crown" disabled={busy} onClick={() => onMaster(person, true)}>Make master</RowButton>
            )}
            {person.role === 'basic' && (
              <RowButton icon="edit" disabled={busy} aria-expanded={editing} onClick={() => setEditing(!editing)}>Edit access</RowButton>
            )}
            <RowButton icon="key" disabled={busy} onClick={() => onReset(person)}>Reset password</RowButton>
            <RowButton icon="power" tone={person.isActive ? 'danger' : ''} disabled={busy} onClick={() => onSwitch(person, !person.isActive)}>
              {person.isActive ? 'Switch off' : 'Switch on'}
            </RowButton>
            <RowButton icon="trash" tone="danger" disabled={busy} onClick={() => onDelete(person)}>Delete</RowButton>
          </>
        )}
      </div>
      {choosingRooms && canHelpElsewhere && (
        <RoomsForm
          person={person}
          rooms={otherRooms}
          busy={busy}
          onClose={() => setChoosingRooms(false)}
          onSave={async (who, rooms) => { if (await onRooms(who, rooms)) setChoosingRooms(false) }}
        />
      )}
      {editing && (
        <AccessForm
          person={person}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={async (who, access) => { if (await onAccess(who, access)) setEditing(false) }}
        />
      )}
    </li>
  )
}

function SupervisorStaff() {
  const [state, setState] = useState({ loading: true, error: '', staff: [], canSetMaster: false, otherRooms: [] })
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [notice, setNotice] = useState(null)

  const load = useCallback(async () => {
    try {
      const data = await send(config.REST_API.Staff.List, 'GET')
      setState({ loading: false, error: '', staff: data.staff || [], canSetMaster: Boolean(data.canSetMaster), otherRooms: data.otherRooms || [] })
    } catch (error) {
      setState({ loading: false, error: error.message, staff: [], canSetMaster: false, otherRooms: [] })
    }
  }, [])

  useEffect(() => { load() }, [load])

  const key = (person) => `${person.role}:${person.id}`
  const replace = (person) => setState((current) => ({
    ...current,
    staff: current.staff.map((item) => (key(item) === key(person) ? { ...item, ...person } : item)),
  }))

  async function onReset(person) {
    if (!window.confirm(`Reset the password for ${person.name}? Their old password stops working.`)) return
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      const data = await send(config.REST_API.Staff.ResetPassword(person.role, person.id), 'POST')
      setNotice({ title: `New password for ${person.name}`, name: person.name, role: person.role, username: person.username, password: data.temporaryPassword })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy('')
    }
  }

  async function onSwitch(person, active) {
    if (!active && !window.confirm(`Switch off ${person.name}? They are signed out at once and cannot sign in until you switch them back on.`)) return
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      const data = await send(config.REST_API.Staff.Active(person.role, person.id), 'PUT', { active })
      replace(data.staff)
      setStatus({ type: 'success', message: `${person.name} is ${active ? 'switched back on' : 'switched off'}.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy('')
    }
  }

  async function onMaster(person, master) {
    const question = master
      ? `Make ${person.name} a master of this game room?\n\nThey can then change its promos, bonuses, settings and staff, and delete players. They get no access to other game rooms.`
      : `Remove master from ${person.name}?\n\nThey stay a supervisor here, but promos, bonuses and settings become view only at once.`
    if (!window.confirm(question)) return
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      const data = await send(config.REST_API.Staff.Master(person.id), 'PUT', { master })
      replace(data.staff)
      setStatus({ type: 'success', message: master ? `${person.name} is now a master of this game room.` : `${person.name} is no longer a master.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy('')
    }
  }

  async function onAccess(person, access) {
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      const data = await send(config.REST_API.Staff.Access(person.id), 'PUT', { access })
      replace(data.staff)
      setStatus({ type: 'success', message: `Access for ${person.name} is saved. It counts at once.` })
      notifyAuditLogUpdated()
      return true
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
      return false
    } finally {
      setBusy('')
    }
  }

  async function onRooms(person, rooms) {
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      const data = await send(config.REST_API.Staff.Rooms(person.id), 'PUT', { rooms })
      replace(data.staff)
      setStatus({ type: 'success', message: `Gamerooms for ${person.name} are saved. It counts at once.` })
      notifyAuditLogUpdated()
      return true
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
      return false
    } finally {
      setBusy('')
    }
  }

  async function onDelete(person) {
    const question = `Delete ${person.name} (${person.username}) for good?\n\n`
      + 'They are signed out at once and their login is removed. This cannot be undone; '
      + 'to add them again you would create a new account. Their past actions stay in the audit log.\n\n'
      + 'To stop someone only for a while, use Switch off instead.'
    if (!window.confirm(question)) return
    setBusy(key(person))
    setStatus({ type: '', message: '' })
    try {
      await send(config.REST_API.Staff.Item(person.role, person.id), 'DELETE')
      setState((current) => ({ ...current, staff: current.staff.filter((item) => key(item) !== key(person)) }))
      setStatus({ type: 'success', message: `${person.name} is deleted.` })
      notifyAuditLogUpdated()
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setBusy('')
    }
  }

  if (state.loading) return <p role="status">Loading staff...</p>
  if (state.error) return <p className="status-banner error" role="alert">{state.error}</p>

  const groups = [
    ['supervisor', 'Supervisors'],
    ['basic', 'Basic users'],
  ]

  return (
    <div className="staff-page">
      <p className="staff-intro">
        Add the people who help run your game room. Everyone you add works in this room only.
        Switching someone off signs them out at once and you can switch them back on later; deleting removes their login for good.
        With Edit access you choose which pages a basic user can open, and if they may approve new players.
      </p>
      <RoomLinkBox />
      {status.message && (
        <p className={`status-banner ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</p>
      )}
      {notice ? (
        <PasswordNotice notice={notice} onDone={() => setNotice(null)} />
      ) : (
        <AddStaffForm
          canSetMaster={state.canSetMaster}
          onAdded={(person, password) => {
            setState((current) => ({ ...current, staff: [...current.staff, person] }))
            setNotice({ title: `${person.name} is added`, name: person.name, role: person.role, username: person.username, password })
          }}
        />
      )}
      {groups.map(([role, title]) => {
        const people = state.staff.filter((person) => person.role === role)
        return (
          <section key={role} className="staff-group" aria-labelledby={`staff-${role}`}>
            <h2 id={`staff-${role}`}>{title} <span>{people.length}</span></h2>
            {people.length === 0 ? (
              <p className="staff-empty">No {title.toLowerCase()} yet.</p>
            ) : (
              <ul className="staff-list">
                {people.map((person) => (
                  <StaffRow key={key(person)} person={person} busy={Boolean(busy)} canSetMaster={state.canSetMaster} otherRooms={state.otherRooms} onMaster={onMaster} onAccess={onAccess} onRooms={onRooms} onReset={onReset} onSwitch={onSwitch} onDelete={onDelete} />
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function SupervisorStaffPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="staff">Staff</StaffTitle></div>
      <SupervisorStaff />
    </AppLayout>
  )
}

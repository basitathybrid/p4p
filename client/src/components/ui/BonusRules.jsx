import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { useIsMasterSupervisor } from '../../bannerAccess'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { bonusForStaff, bonusNotice } from '../../bonusRules'
import { POINTS_CHANGED_EVENT } from '../../gameCreditEvents'
import { useRemembered } from '../../useRemembered'
import chest from '../../assets/bonus-chest.svg'
import { Icon } from './Icon'
import './BonusRules.css'
import { useRefreshes } from '../../live'

const API = config.REST_API.Bonus

async function request(url, role, options = {}) {
  const response = await fetch(url, {
    cache: 'no-store', ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem(`p4p_${role}_token`)}` },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.')
  return data.bonus
}

// Where the signed-in player stands; null until known, or when there is nothing to say.
export function useBonus() {
  const [bonus, setBonus] = useRemembered('bonus')
  const refreshes = useRefreshes()
  useEffect(() => {
    let open = true
    const load = () => request(API.Me, 'customer').then((next) => { if (open) setBonus(next) }).catch(() => {})
    load()
    window.addEventListener(POINTS_CHANGED_EVENT, load)
    return () => { open = false; window.removeEventListener(POINTS_CHANGED_EVENT, load) }
  }, [setBonus, refreshes])
  return bonus
}

// "Bonus points maxed", "Free rewards locked", or what is left of a Bronze player's 30 days: the chained
// chest (Damian's picture, 2026-12-31; drawn by test-data/bonus-chest/draw.py).
export function BonusNotice({ where }) {
  const notice = bonusNotice(useBonus(), where)
  const { pathname } = useLocation()
  if (!notice) return null
  return (
    <section className={`bonus-notice is-${notice.tone}`} aria-label="Free rewards">
      <img src={chest} alt="" width="596" height="536" />
      <div>
        <b>{notice.title}</b>
        <p>{notice.text} <strong>{notice.strong}</strong></p>
        {notice.verify && pathname !== '/customer/birthday' && <Link className="bonus-verify" to="/customer/birthday">Verify now</Link>}
        <span className="bonus-track" aria-hidden="true"><i style={{ width: `${notice.percent}%` }} /></span>
        <span className="bonus-foot">
          {notice.resets && <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 14.500a8.200 8.200 0 1 0 .6-6.700M4.300 3.800v4.300h4.300M12 7.500V12l3 2.200" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" /></svg>{notice.resets}</span>}
          {notice.next && <span>{notice.next}</span>}
          {notice.count && <em>{notice.count}</em>}
        </span>
      </div>
    </section>
  )
}

// In a player's record: locked or not, and for the master account the way to unlock by hand.
export function StaffBonus({ phone, role }) {
  const [bonus, setBonus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isMaster = useIsMasterSupervisor(role === 'supervisor')
  useEffect(() => {
    let open = true
    setBonus(null)
    setError('')
    request(API.Player(phone), role).then((next) => { if (open) setBonus(next) }).catch((problem) => { if (open) setError(problem.message) })
    return () => { open = false }
  }, [phone, role])

  const change = async (unlocked) => {
    setBusy(true)
    setError('')
    try {
      setBonus(await request(API.Player(phone), role, { method: 'PUT', body: JSON.stringify({ unlocked }) }))
      notifyAuditLogUpdated()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  if (!bonus && !error) return null
  const shown = bonus && bonusForStaff(bonus)
  return (
    <section className={`bonus-staff is-${shown?.tone || 'locked'}`} aria-label="Free rewards">
      {shown && (
        <div>
          <b><Icon name={shown.tone === 'open' ? 'gift' : 'lock'} /> Free rewards: {shown.title}</b>
          <small>{shown.text}</small>
        </div>
      )}
      {shown && isMaster && (!bonus.enough || bonus.byHand) && (
        <button type="button" disabled={busy} onClick={() => change(!bonus.byHand)}>{busy ? 'Saving...' : bonus.byHand ? 'Undo unlock' : 'Unlock'}</button>
      )}
      {error && <p className="bonus-error" role="alert">{error}</p>}
    </section>
  )
}

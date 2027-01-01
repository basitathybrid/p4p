import { useNavigate } from 'react-router-dom'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import { mayOpenPage, useStaffAccess } from '../../staffAccess'
import { useAppLayout } from '../layout/AppLayout'
import './PlayerWorkSwitch.css'

const PAGES = [['approvals', 'Members Approval'], ['game-accounts', 'Game Accounts']]

// From approving a player to sending them their game login, and back, in the same game room. Only for who may
// open both pages.
export function PlayerWorkSwitch({ role, page, room }) {
  const navigate = useNavigate()
  const access = useStaffAccess()
  const { features } = useRoomFeatures(role)
  const { approvalsWaiting, accountsWaiting } = useAppLayout()
  const base = role === 'basic' ? '/basic-user' : '/supervisor'
  const waiting = { approvals: approvalsWaiting, 'game-accounts': accountsWaiting }
  if (!PAGES.every(([id]) => isPathOn(features, `${base}/${id}`) && (role !== 'basic' || mayOpenPage(access, `${base}/${id}`)))) return null
  return (
    <nav className="player-work-switch" aria-label="Players">
      {PAGES.map(([id, label]) => (
        <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => { if (page !== id) navigate(`${base}/${id}${room ? `?room=${room}` : ''}`) }}>
          <span>{label}</span>{waiting[id] > 0 && <b aria-label={`${waiting[id]} waiting`}>{waiting[id] > 99 ? '99+' : waiting[id]}</b>}
        </button>
      ))}
    </nav>
  )
}

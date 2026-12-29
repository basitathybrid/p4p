import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import gift from '../../assets/gold/birthday-gift.svg'
import config from '../../config'
import { useRefreshes } from '../../live'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { isDue, setupGate, shownMark, verifyGate } from '../../setupRules'
import { Popup } from './Popup'
import './VerifyAgainPopup.css'

const SHOWN_KEY = 'p4p_verify_shown'
const WAIT_MS = 4000

const token = () => window.localStorage.getItem('p4p_customer_token')
const due = () => { try { return isDue(window.sessionStorage.getItem(SHOWN_KEY), token()) } catch { return false } }

// The dialog puts the keyboard here first, not on the X with a ring around it.
const startHere = (title) => title?.setAttribute('autofocus', '')

// On the player's home page, for players whose ID from before Didit was deleted. The server says who
// (server/birthdayAgain.js), so it stops by itself once the birthday is verified or being checked.
export function VerifyAgainPopup() {
  const { features } = useRoomFeatures('customer')
  const on = isOn(features, 'birthday_freeplay')
  const refreshes = useRefreshes()
  const navigate = useNavigate()
  const [needed, setNeeded] = useState(null)
  const [open, setOpen] = useState(false)
  const setupDone = useSyncExternalStore(setupGate.subscribe, setupGate.isClear)

  useEffect(() => {
    if (!on) { setNeeded(false); return undefined }
    const controller = new AbortController()
    fetch(config.REST_API.Birthday.Again, { cache: 'no-store', headers: { Authorization: `Bearer ${token()}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setNeeded((before) => (data ? data.again : Boolean(before))))
      .catch(() => { if (!controller.signal.aborted) setNeeded(Boolean) })
    return () => controller.abort()
  }, [on, refreshes])

  useEffect(() => {
    if (open) return undefined
    if (needed === null) {
      // Too slow: the wheel need not wait any longer.
      const timer = setTimeout(() => verifyGate.set(true), WAIT_MS)
      return () => clearTimeout(timer)
    }
    if (!needed || !due()) { verifyGate.set(true); return undefined }
    if (!setupDone) return undefined
    const show = () => {
      if (document.hidden || document.querySelector('dialog[open], [aria-modal="true"]')) return false
      try { window.sessionStorage.setItem(SHOWN_KEY, shownMark(token())) } catch { return true }
      verifyGate.set(false)
      setOpen(true)
      return true
    }
    if (show()) return undefined
    const timer = setInterval(() => { if (show()) clearInterval(timer) }, 1000)
    return () => clearInterval(timer)
  }, [open, needed, setupDone, refreshes])
  // Leaving the home page: the next visit decides again.
  useEffect(() => () => verifyGate.set(false), [])

  // Verified on another device meanwhile.
  useEffect(() => { if (needed === false) setOpen(false) }, [needed])

  return open && (
    <Popup className="verify-again" labelledBy="verify-again-title" describedBy="verify-again-text" onClose={() => setOpen(false)}>
      <img className="verify-again-gift" src={gift} alt="" width="340" height="300" />
      <div className="verify-again-body">
        <h2 id="verify-again-title" tabIndex={-1} ref={startHere}>Please verify your <b>birthday again</b></h2>
        <p id="verify-again-text">We now check IDs with Didit, our ID checking partner, and deleted the photo you sent before. Have your ID ready. It usually takes about 2 minutes.</p>
        <button type="button" className="verify-again-go" onClick={() => navigate('/customer/birthday')}>Verify now</button>
        <button type="button" className="verify-again-later" onClick={(event) => event.currentTarget.closest('dialog').querySelector('.popup-close').click()}>Later</button>
      </div>
    </Popup>
  )
}

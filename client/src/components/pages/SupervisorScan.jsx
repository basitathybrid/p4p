import { staffPath } from '../../staffRole'
import { mayOpenPage, useStaffAccess } from '../../staffAccess'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import config from '../../config'
import { AppLayout } from '../layout/AppLayout'
import { StaffTitle } from '../ui/PageTitle'
import { Icon } from '../ui/Icon'
import { QrCode } from '../ui/QrCode'
import { CopyLink, roomLinkFor } from '../ui/RoomLinkBox'
import { cameraProblem, openCamera, watchForCode } from '../../qrCamera'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { requestJson } from './GameCredit'
import './SupervisorScan.css'

// Staff scan a player's Perk Pass to put them on this game room's waiting list. People who are new
// to Play4Perks scan the room's own code instead and sign up on their phone.

const RESULTS = {
  added: { icon: 'check', title: 'Added to your waiting list', text: 'Check their details, then approve them.', link: 'Check and approve' },
  waiting: { icon: 'pending', title: 'Already waiting for approval', text: 'This player asked to join before.', link: 'Check and approve' },
  member: { icon: 'user', title: 'Already your player', text: 'Nothing to do, they are approved here.' },
}

function Result({ scan, onNext }) {
  const button = useRef(null)
  const mayReview = mayOpenPage(useStaffAccess(), staffPath('/supervisor/approvals'))
  useEffect(() => { button.current?.focus({ preventScroll: true }) }, [scan])
  if (scan.busy) return <div className="scan-result" role="status"><span className="scan-wait" /><b>Checking the pass…</b></div>
  if (scan.error) {
    return (
      <div className="scan-result is-problem" role="alert">
        <span className="scan-mark"><Icon name="x" /></span>
        <b>Not added</b>
        <p>{scan.error}</p>
        <button ref={button} type="button" className="scan-main" onClick={onNext}>Scan again</button>
      </div>
    )
  }
  const { icon, title, text, link } = RESULTS[scan.result]
  return (
    <div className={`scan-result is-${scan.result}`} role="status">
      <span className="scan-mark"><Icon name={icon} /></span>
      <b>{title}</b>
      <strong>{scan.player.name}</strong>
      <span className="scan-phone">{scan.player.phone}</span>
      <p>{scan.turnedDownBefore ? 'Your staff turned this player down before. Check their details again.' : text}</p>
      <div className="scan-buttons">
        <button ref={button} type="button" className="scan-main" onClick={onNext}>Scan next</button>
        {link && mayReview && <Link className="scan-second" to={staffPath(`/supervisor/approvals?application=${encodeURIComponent(scan.player.phone)}#pending-applications`)}>{link}</Link>}
      </div>
    </div>
  )
}

function Scanner({ roomName }) {
  const video = useRef(null)
  const camera = useRef(null)
  const alive = useRef(true)
  const [view, setView] = useState('closed') // closed, opening, open
  const [mirrored, setMirrored] = useState(false)
  const [problem, setProblem] = useState('')
  const [scan, setScan] = useState(null)
  const [typed, setTyped] = useState('')

  const close = useCallback(() => {
    camera.current?.close()
    camera.current = null
    setView('closed')
  }, [])

  // The camera never stays on behind another page, tab or app.
  useEffect(() => {
    alive.current = true
    const hide = () => { if (document.visibilityState === 'hidden') close() }
    document.addEventListener('visibilitychange', hide)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', hide)
      camera.current?.close()
      camera.current = null
    }
  }, [close])

  const send = useCallback(async (text) => {
    setScan({ busy: true })
    try {
      const data = await requestJson(config.REST_API.Supervisor.Scan, 'supervisor', { method: 'POST', body: JSON.stringify({ text }) })
      setScan(data)
      if (data.result === 'added') notifyAuditLogUpdated()
    } catch (error) {
      setScan({ error: error.message })
    }
  }, [])

  // Looks for a code whenever the camera is open and no result is showing.
  const looking = view === 'open' && !scan
  useEffect(() => {
    if (!looking) return undefined
    return watchForCode(video.current, (text) => {
      if (text === null) { close(); setProblem('The scanner did not load. Check your connection, then try again.'); return }
      navigator.vibrate?.(60)
      send(text)
    })
  }, [looking, send, close])

  const open = async () => {
    setProblem('')
    setScan(null)
    setView('opening')
    try {
      const opened = await openCamera(video.current)
      if (!alive.current || document.visibilityState === 'hidden') { opened.close(); return }
      camera.current = opened
      opened.onEnded(close)
      setMirrored(opened.mirrored)
      setView('open')
    } catch (error) {
      if (!alive.current) return
      setView('closed')
      setProblem(cameraProblem(error))
    }
  }

  const next = () => { setScan(null); if (view !== 'open') open() }
  const submit = (event) => {
    event.preventDefault()
    const text = typed.trim()
    setTyped('')
    if (text) send(text)
  }

  return (
    <section className="scan-card" aria-labelledby="scan-title">
      <h2 id="scan-title">Scan a player</h2>
      <p>The player opens <b>My Profile &amp; Logins</b> in the Play4Perks menu and shows their Perk Pass. Players who are in another game room can’t be added. {roomName ? `They go on the waiting list of ${roomName}.` : ''}</p>
      <div className={`scan-view is-${view}${scan ? ' has-result' : ''}`}>
        <video ref={video} className={mirrored ? 'is-mirrored' : ''} playsInline muted aria-label="Camera" />
        <i className="scan-corner" /><i className="scan-corner" /><i className="scan-corner" /><i className="scan-corner" />
        {looking && <span className="scan-line" aria-hidden="true" />}
        {!scan && view !== 'open' && (
          <div className="scan-start">
            <Icon name="camera" />
            <button type="button" className="scan-main" disabled={view === 'opening'} onClick={open}>{view === 'opening' ? 'Opening…' : 'Open camera'}</button>
          </div>
        )}
        {scan && <Result scan={scan} onNext={next} />}
      </div>
      {looking && <p className="scan-hint" role="status">Hold the QR code inside the corners. <button type="button" onClick={close}>Close camera</button></p>}
      {problem && <div className="status-banner error" role="alert">{problem}</div>}
      <form className="scan-typed" onSubmit={submit}>
        <label htmlFor="scan-typed">Handheld scanner</label>
        <span>
          <input id="scan-typed" value={typed} maxLength={500} placeholder="Tap here, then scan" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" onChange={(event) => setTyped(event.target.value)} />
          <button type="submit" className="scan-second" disabled={!typed.trim() || scan?.busy}>Add</button>
        </span>
      </form>
    </section>
  )
}

function NewPlayers({ room }) {
  const link = roomLinkFor(room.roomCode)
  return (
    <section className="scan-card scan-new" aria-labelledby="scan-new-title">
      <h2 id="scan-new-title">New to Play4Perks?</h2>
      <p>They scan this with their phone’s camera and sign up. Your game room is already filled in.</p>
      <div className="scan-room-code"><QrCode text={link} label={`Sign-up QR code of ${room.name}`} /></div>
      <b className="scan-room-name">{room.name}</b>
      <CopyLink link={link} compact />
    </section>
  )
}

export function SupervisorScanPage() {
  const [room, setRoom] = useState(null)
  useEffect(() => { requestJson(config.REST_API.Supervisor.Scan, 'supervisor').then((data) => setRoom(data.room)).catch(() => { /* the scanner works without its name */ }) }, [])
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><StaffTitle picture="scanner">Sign Up Scanner</StaffTitle></div>
      <div className="scan-page">
        <Scanner roomName={room?.name} />
        {room && <NewPlayers room={room} />}
      </div>
    </AppLayout>
  )
}

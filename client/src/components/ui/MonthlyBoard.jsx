import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import config from '../../config'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { openSound, readySound, restSound } from '../../gorilla/sound'
import { TIMES, playBoard } from '../../leaderboardShow'
import { useRoomFeatures } from '../../roomFeatures'
import { diamondGate, gorillaGate, monthGate } from '../../setupRules'
import { LeaderboardPopup } from './Leaderboard'
import { MonthlyBoardArt } from './MonthlyBoardArt'
import { Popup } from './Popup'
import { SpinBurst } from './SpinWin'
import './MonthlyBoard.css'

const BURST_MS = 2000 // the first places are up
const SOUND_MS = 6000
const PLACES = ['1st', '2nd', '3rd']
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const nf = (value) => Number(value || 0).toLocaleString('en-US')
const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' })

// What a screen reader says instead of the picture.
const Spoken = ({ board }) => [['Contributors', board.contributors], ['Free Points', board.freePoints]].map(([title, rows]) => (
  <div key={title} className="mb-read"><h3>{title}</h3><ol>{rows.map((row, index) => <li key={index}>{`${PLACES[index]}: ${row.name}${row.points === undefined ? '' : `, ${nf(row.points)} points`}${row.gift ? `, gets ${nf(row.gift)} points` : ''}`}</li>)}</ol></div>
))

// Once a month: the board lands, the places come up one after another, then confetti over everything.
export function MonthlyBoardPopup({ board, onViewAll, onClose }) {
  const month = monthName(board.month)
  const [burst, setBurst] = useState(false)
  const own = [...board.contributors, ...board.freePoints].some((row) => row.own)
  useEffect(() => {
    if (still()) return undefined
    let gone = false
    let hush = null
    const startedAt = performance.now()
    const timer = setTimeout(() => setBurst(true), BURST_MS)
    readySound().then((audio) => {
      if (!audio || gone) return
      hush = playBoard(audio, { times: TIMES, from: (performance.now() - startedAt) / 1000, rows: 0, entrance: true })
      restSound(SOUND_MS)
    }).catch(() => { /* no sound on this device */ })
    return () => { gone = true; clearTimeout(timer); hush?.(); restSound() }
  }, [])
  const leave = (event) => event.currentTarget.closest('dialog').querySelector('.popup-close').click()
  return (
    <Popup className="month-popup" labelledBy="month-title" onClose={onClose}>
      <i className="mb-rays" aria-hidden="true" />
      <div className="mb-top"><h2 id="month-title">{month} Champions</h2><p>Congratulations to our players of the month!</p></div>
      <div className="mb-board">
        <MonthlyBoardArt board={board} month={month} viewAll={Boolean(onViewAll)} />
        {onViewAll && <button type="button" className="mb-view" aria-label="View all: open the leaderboard" onClick={(event) => { openSound(); onViewAll(); leave(event) }} />}
        <Spoken board={board} />
      </div>
      <div className="mb-end">
        {own && board.given > 0 && <p className="mb-won">You won <b>{nf(board.given)} points!</b></p>}
        {own && board.held > 0 && <p className="mb-won">You won <b>{nf(board.held)} points!</b> They are added once your free rewards are unlocked.</p>}
        <button type="button" className="spin-button mb-go" onClick={leave}>Continue</button>
      </div>
      {burst && <SpinBurst />}
    </Popup>
  )
}

const token = () => window.localStorage.getItem('p4p_customer_token') || ''
// Kept while the page is loaded, for a player whose connection failed when it was saved.
let shownFor = ''

function saveSeen(month) {
  const session = recallCustomerData('session')
  if (session?.monthlyBoard) rememberCustomerData('session', { ...session, monthlyBoard: null })
  fetch(config.REST_API.Customer.MonthlyBoardSeen, { method: 'POST', body: JSON.stringify({ month }), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` } }).catch(() => {})
}

// On Home, after the gorilla and the Diamond show, before every other pop-up. "View all" goes on to the leaderboard.
export function MonthlyOpening({ usage }) {
  const board = usage?.monthly_board || null
  const { features } = useRoomFeatures('customer')
  const [show, setShow] = useState(null)
  const [all, setAll] = useState(false)
  const gorillaDone = useSyncExternalStore(gorillaGate.subscribe, gorillaGate.isClear)
  const diamondDone = useSyncExternalStore(diamondGate.subscribe, diamondGate.isClear)
  const next = useRef(false)

  useEffect(() => {
    if (show || all) return undefined
    if (!board) { monthGate.set(true); return undefined }
    if (shownFor === `${token()}|${board.month}`) { saveSeen(board.month); monthGate.set(true); return undefined }
    monthGate.set(false)
    if (!gorillaDone || !diamondDone) return undefined
    let timer = 0
    const start = () => {
      if (document.hidden || !gorillaGate.isClear() || !diamondGate.isClear() || document.querySelector('dialog[open], [aria-modal="true"], .global-loader')) return
      clearInterval(timer)
      shownFor = `${token()}|${board.month}`
      setShow(board)
    }
    timer = setInterval(start, 200)
    return () => clearInterval(timer)
  }, [board, show, all, gorillaDone, diamondDone])
  // Leaving Home: nothing there waits for it any more.
  useEffect(() => () => monthGate.set(true), [])

  const close = () => {
    saveSeen(show.month)
    setShow(null)
    if (next.current) setAll(true)
    else monthGate.set(true)
  }
  if (show) return <MonthlyBoardPopup board={show} onViewAll={features.leaderboard === true ? () => { next.current = true } : undefined} onClose={close} />
  return all && <LeaderboardPopup onClose={() => { next.current = false; setAll(false); monthGate.set(true) }} />
}

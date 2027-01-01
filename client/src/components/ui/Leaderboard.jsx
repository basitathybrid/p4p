import { useEffect, useRef, useState } from 'react'
import config from '../../config'
import { usePicture } from '../../usePicture'
import { AGAIN, TIMES, playBoard } from '../../leaderboardShow'
import { openSound, readySound, restSound } from '../../gorilla/sound'
import cat from '../../assets/board/cat.jpg'
import dragon from '../../assets/board/dragon.jpg'
import gorilla from '../../assets/board/gorilla.jpg'
import lion from '../../assets/board/lion.jpg'
import panda from '../../assets/board/panda.jpg'
import phoenix from '../../assets/board/phoenix.jpg'
import tiger from '../../assets/board/tiger.jpg'
import { Popup } from './Popup'
import './Leaderboard.css'

const FACES = [lion, tiger, panda, dragon, gorilla, phoenix, cat]
const PERIODS = [['today', 'Today'], ['week', 'This Week'], ['all', 'All Time']]
const COUNT_MS = 900
const SOUND_REST_MS = 2500
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const number = (points) => points.toLocaleString('en-US')

// One period's board, or null when it can't be read; `tell` then hears why.
export function loadBoard(period, tell) {
  return fetch(config.REST_API.Leaderboard.Board(period), { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
    .then(async (response) => {
      const data = await response.json()
      if (response.ok) return data
      tell?.(data.message)
      return null
    })
    .then((data) => (data ? { period: data.period, players: data.players, me: data.me } : null))
    .catch(() => null)
}

// Without a picture of their own a player gets one of our animals: always the same one, unless a
// player right above already has it.
function withFaces(players) {
  const taken = []
  return players.map((player) => {
    let face = parseInt(player.id.slice(0, 6), 16) % FACES.length
    while (taken.slice(-5).includes(face)) face = (face + 1) % FACES.length
    if (!player.photo) taken.push(face)
    return { ...player, face: FACES[face] }
  })
}

function Face({ player, period }) {
  const photo = usePicture(player.photo && `face:${player.photo}`, config.REST_API.Leaderboard.Photo(period, player.id))
  return <span className="board-face" aria-hidden="true"><img src={photo || player.face} alt="" /></span>
}

// Counts up from 0 once its place has come in. Screen readers get the whole number at once.
function Counted({ points, wait }) {
  const [shown, setShown] = useState(() => (still() ? points : 0))
  useEffect(() => {
    if (still()) return undefined
    let frame
    const start = performance.now() + wait * 1000
    const step = (now) => {
      const part = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setShown(Math.round(points * (1 - (1 - part) ** 3)))
      if (part < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [points, wait])
  return <strong><span aria-hidden="true">{number(shown)} PTS</span><span className="board-read">{number(points)} points</span></strong>
}

const Crown = () => (
  <svg viewBox="0 0 64 44" className="board-crown" aria-hidden="true">
    <defs><linearGradient id="board-gold" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff3b8" /><stop offset=".45" stopColor="#ffc93a" /><stop offset="1" stopColor="#c8760b" /></linearGradient></defs>
    <path d="M8 38 3 13l14 9L32 4l15 18 14-9-5 25z" fill="url(#board-gold)" stroke="#8a4a04" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M8 34h48l-1 7H9z" fill="url(#board-gold)" stroke="#8a4a04" strokeWidth="1.2" strokeLinejoin="round" />
    <g fill="url(#board-gold)" stroke="#8a4a04" strokeWidth="1"><circle cx="3.5" cy="12" r="3" /><circle cx="32" cy="4" r="3.4" /><circle cx="60.5" cy="12" r="3" /></g>
    <path d="m32 22 5 6-5 6-5-6z" fill="#b13bff" stroke="#fff3b8" strokeWidth="1" /><circle cx="18" cy="29" r="2.4" fill="#ff5fd2" /><circle cx="46" cy="29" r="2.4" fill="#ff5fd2" />
  </svg>
)

const PLACES = [[2, 'second'], [1, 'first'], [3, 'third']]

function Podium({ players, period, times }) {
  return (
    <ol className="board-podium">
      {PLACES.map(([rank, name]) => {
        const player = players[rank - 1]
        return (
          <li key={rank} className={`board-place is-${name}${player?.own ? ' is-own' : ''}`} value={rank}>
            <div className="board-ring">
              {rank === 1 && <Crown />}
              {player ? <Face player={player} period={period} /> : <span className="board-face is-open" aria-hidden="true">?</span>}
            </div>
            <div className="board-block">
              <b className="board-plate" aria-hidden="true"><span>{rank}</span></b>
              <span className="board-name">{player ? player.name : 'Open spot'}{player?.own && <i>You</i>}</span>
              {player && <Counted points={player.points} wait={times[name] + .15} />}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const Row = ({ player, period, index }) => (
  <li className={`board-row${player.own ? ' is-own' : ''}`} style={{ '--i': index }} value={player.rank}>
    <b>{number(player.rank)}</b><Face player={player} period={period} />
    <span className="board-name">{player.name}{player.own && <i>You</i>}</span>
    <strong>{number(player.points)}<span className="board-read"> points</span></strong>
  </li>
)

// Right after the Daily Spin: light sweeps over the page, the board lands, and the best three come up
// one after another, with sound. `first` is this week's board; the other two are read when asked for.
// Without `first` (from the menu) this week's is read here.
export function LeaderboardPopup({ first, onClose }) {
  const [period, setPeriod] = useState(first?.period || 'week')
  const [boards, setBoards] = useState(first ? { [first.period]: first } : {})
  const [failed, setFailed] = useState(false)
  const [why, setWhy] = useState('')
  const show = (next) => loadBoard(next, setWhy).then((loaded) => { if (loaded) setBoards((all) => ({ ...all, [next]: loaded })); else setFailed(next) })
  const [moved, setMoved] = useState(false)
  const hush = useRef(null)
  const list = useRef(null)
  const board = boards[period]
  const times = moved ? AGAIN : TIMES
  const players = board ? withFaces(board.players) : []
  const rows = players.slice(3)
  const mine = board?.me && board.me.rank > players.length ? withFaces([board.me])[0] : null

  useEffect(() => {
    if (!board || still()) return undefined
    let gone = false
    const startedAt = performance.now()
    readySound().then((audio) => {
      if (!audio || gone) return
      hush.current = playBoard(audio, { times, from: (performance.now() - startedAt) / 1000, rows: Math.min(7, Math.max(0, board.players.length - 3)), entrance: !moved })
      restSound((times.rows + SOUND_REST_MS / 1000) * 1000)
    }).catch(() => { /* no sound on this device */ })
    return () => { gone = true; hush.current?.(); hush.current = null }
  }, [board, moved, times])
  useEffect(() => () => restSound(), [])
  const fromMenu = useRef(!first)
  useEffect(() => { if (fromMenu.current) { fromMenu.current = false; show('week') } }, [])

  const choose = (next) => {
    if (next === period) return
    openSound()
    setMoved(true)
    setPeriod(next)
    setFailed(false)
    if (list.current) list.current.scrollTop = 0
    if (!boards[next]) show(next)
  }

  const style = Object.fromEntries(Object.entries(times).map(([name, seconds]) => [`--t-${name.toLowerCase()}`, `${seconds}s`]))
  return (
    <Popup className={`board-popup${moved ? ' is-again' : ''}`} labelledBy="board-title" onClose={onClose}>
      <i className="board-sweep" aria-hidden="true" /><i className="board-sweep is-back" aria-hidden="true" />
      <i className="board-rays" aria-hidden="true" />
      <h2 id="board-title"><span>Leaderboard</span></h2>
      <div className="board-tabs" role="group" aria-label="Points of">
        {PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={key === period} onClick={() => choose(key)}>{label}</button>)}
      </div>
      <div key={period} className="board-body" style={style} aria-busy={!board && !failed}>
        {board && !players.length && <p className="board-empty">No points yet. Be the first one here!</p>}
        {!board && failed === period && <p className="board-empty" role="alert">{why || 'Unable to load the leaderboard. Please try again later.'}</p>}
        {players.length > 0 && <Podium players={players} period={period} times={times} />}
        {players.length > 0 && (
          <div className="board-list">
            {rows.length > 0 && <p className="board-heads" aria-hidden="true"><span>Player</span><span>Points</span></p>}
            {rows.length > 0 && <ol ref={list} start={4}>{rows.map((player, index) => <Row key={player.id} player={player} period={period} index={index} />)}</ol>}
            {mine && <ol className="board-mine" start={mine.rank}><Row player={mine} period={period} index={Math.min(rows.length, 5)} /></ol>}
          </div>
        )}
      </div>
      <button type="button" className="spin-button board-go" onClick={(event) => event.currentTarget.closest('dialog').querySelector('.popup-close').click()}>Continue</button>
    </Popup>
  )
}

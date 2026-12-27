import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import popularGamesPicture from '../../assets/gold/games.png'
import { Icon } from './Icon'
import { POPULAR_GAMES } from '../../data/popularGames'
import { useOrderedGames } from '../../useOrderedGames'
import { trackEvent } from '../../analytics'
import { GameEffect } from './GameEffect'

const SLIDE_MS = 4000
const REST_AFTER_TOUCH_MS = 8000
const PAGE_LOADS_MS = 1800

const wantsStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// The games pop in only the first time after the app is opened, not on every visit to the page.
let popped = false

// Popular games in one row that slides: arrows and dots move one game at a time. Phones show two
// games at once, tablets three, and the full-width strip on desktop (`wide`) four.
// While it is on the screen the logos move and the row slides on by itself. It waits for a player
// who touches it, points at it or uses the keyboard, and it stays still for one who asked for
// less motion.
export function PopularGamesCarousel({ wide = false }) {
  const games = useOrderedGames(POPULAR_GAMES)
  const trackRef = useRef(null)
  const [first, setFirst] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  // How many scroll stops there are: one per game, less the ones already in view.
  const [stops, setStops] = useState(1)
  const sectionRef = useRef(null)
  const touched = useRef(0)
  const [moving, setMoving] = useState(false)
  // 'waiting' until it is first seen, then 'entering' while the games pop in, then ''.
  const [entrance, setEntrance] = useState(() => (popped || wantsStill() || !window.IntersectionObserver ? '' : 'waiting'))

  function step() {
    const track = trackRef.current
    const tile = track?.firstElementChild
    if (!tile) return 0
    return tile.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || 0)
  }

  function onScroll() {
    const track = trackRef.current
    if (!track) return
    const width = step()
    if (width) {
      setFirst(Math.round(track.scrollLeft / width))
      const gap = parseFloat(getComputedStyle(track).columnGap || 0)
      const columns = Math.round((track.scrollWidth + gap) / width)
      setStops(Math.max(1, columns - Math.floor((track.clientWidth + gap + 1) / width) + 1))
    }
    setAtEnd(track.scrollLeft + track.clientWidth >= track.scrollWidth - 4)
  }

  useEffect(() => {
    onScroll()
    window.addEventListener('resize', onScroll)
    return () => window.removeEventListener('resize', onScroll)
  }, [])

  useEffect(() => {
    if (wantsStill() || !window.IntersectionObserver) return undefined
    let settled = 0
    const opened = Date.now()
    const observer = new IntersectionObserver(([entry]) => {
      setMoving(entry.isIntersecting)
      clearTimeout(settled)
      if (!entry.isIntersecting) return
      // While the page is still loading, this section is on the screen until the parts above it
      // have come in, so the games wait a moment before they pop in.
      settled = setTimeout(() => {
        popped = true
        setEntrance((now) => (now === 'waiting' ? 'entering' : now))
      }, Math.max(150, PAGE_LOADS_MS - (Date.now() - opened)))
    }, { threshold: 0.2 })
    observer.observe(sectionRef.current)
    return () => { clearTimeout(settled); observer.disconnect() }
  }, [])

  // Slides on by itself; after the last game it goes back to the first.
  useEffect(() => {
    if (!moving || stops < 2) return undefined
    const timer = setInterval(() => {
      const section = sectionRef.current
      const busy = Date.now() - touched.current < REST_AFTER_TOUCH_MS
        || section.querySelector(':focus-visible')
        || (window.matchMedia('(hover: hover)').matches && section.matches(':hover'))
      if (!busy && !document.hidden) goTo(atEnd ? 0 : first + 1)
    }, SLIDE_MS)
    return () => clearInterval(timer)
  }, [moving, stops, first, atEnd])

  const onTouch = () => { touched.current = Date.now() }

  function goTo(index) {
    const track = trackRef.current
    if (!track) return
    const target = Math.max(0, Math.min(stops - 1, index))
    track.scrollTo({ left: target * step(), behavior: 'smooth' })
  }

  return (
    <section
      ref={sectionRef}
      className={`cm-games${wide ? ' is-wide' : ''}${moving ? ' is-moving' : ''}${entrance ? ` is-${entrance}` : ''}`}
      aria-labelledby="cm-games-title"
      onPointerDown={onTouch}
      onTouchMove={onTouch}
      onWheel={onTouch}
    >
      <div className="cm-games-head">
        <h2 id="cm-games-title" className="has-heading-picture"><span className="stat-picture heading-picture"><img src={popularGamesPicture} alt="" /></span> Popular Games</h2>
        <Link to="/customer/games" className="cm-games-all">View All <Icon name="arrowRight" /></Link>
      </div>
      <div className="cm-games-body">
        <div className="cm-games-track" ref={trackRef} onScroll={onScroll}>
          {games.map((game, index) => {
            const inner = (<><span className="game-logo-art"><span className="game-logo-live" style={{ '--picture': `url("${game.image}")` }}><img src={game.image} decoding="sync" alt="" /></span><GameEffect name={game.effect} /></span><span className="game-logo-name">{game.name}</span></>)
            const look = {
              className: 'game-logo cm-game',
              style: { '--place': index },
              onAnimationEnd: index === games.length - 1 ? (event) => { if (event.animationName === 'game-enter') setEntrance('') } : undefined,
            }
            return game.slug ? (
              <Link key={game.name} to={`/customer/games/${game.slug}`} {...look}>{inner}</Link>
            ) : (
              <a key={game.name} href={game.url} target="_blank" rel="noopener noreferrer" {...look} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{inner}</a>
            )
          })}
        </div>
        {first > 0 && (
          <button type="button" className="cm-games-arrow is-prev" aria-label="Previous games" onClick={() => goTo(first - 1)}><Icon name="chevron-left" /></button>
        )}
        {!atEnd && (
          <button type="button" className="cm-games-arrow is-next" aria-label="More games" onClick={() => goTo(first + 1)}><Icon name="chevron" /></button>
        )}
      </div>
      <div className="cm-games-dots">
        {stops > 1 && Array.from({ length: stops }, (_, index) => (
          <button
            key={index}
            type="button"
            className={index === Math.min(first, stops - 1) ? 'is-active' : ''}
            aria-label={`Show games, position ${index + 1} of ${stops}`}
            aria-current={index === Math.min(first, stops - 1) ? 'true' : undefined}
            onClick={() => goTo(index)}
          />
        ))}
      </div>
    </section>
  )
}

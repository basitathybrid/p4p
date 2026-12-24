import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { POPULAR_GAMES } from '../../data/popularGames'
import { trackEvent } from '../../analytics'

// Swipeable popular games: arrows and dots move one column at a time. Phones show two rows
// (four games in view), tablets one row, and the tall desktop card (`tall`) two rows again; the
// CSS decides.
export function PopularGamesCarousel({ tall = false }) {
  const trackRef = useRef(null)
  const [first, setFirst] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  // How many scroll stops there are: one per column, less the ones already in view.
  const [stops, setStops] = useState(1)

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

  function goTo(index) {
    const track = trackRef.current
    if (!track) return
    const target = Math.max(0, Math.min(stops - 1, index))
    track.scrollTo({ left: target * step(), behavior: 'smooth' })
  }

  return (
    <section className={`cm-games${tall ? ' is-tall' : ''}`} aria-labelledby="cm-games-title">
      <div className="cm-games-head">
        <h2 id="cm-games-title"><Icon name="gamepad" /> Popular Games</h2>
        <Link to="/customer/games" className="cm-games-all">View All <Icon name="arrowRight" /></Link>
      </div>
      <div className="cm-games-body">
        <div className="cm-games-track" ref={trackRef} onScroll={onScroll}>
          {POPULAR_GAMES.map((game, index) => {
            const inner = (<><span className="game-logo-art"><img src={game.image} alt="" /></span><span className="game-logo-name">{game.name}</span></>)
            // With two rows, each screen of four reads left to right, then down.
            const place = { '--game-column': Math.floor(index / 4) * 2 + (index % 2) + 1, '--game-row': Math.floor((index % 4) / 2) + 1 }
            return game.slug ? (
              <Link key={game.name} to={`/customer/games/${game.slug}`} className="game-logo cm-game" style={place}>{inner}</Link>
            ) : (
              <a key={game.name} href={game.url} target="_blank" rel="noopener noreferrer" className="game-logo cm-game" style={place} onClick={() => trackEvent('open_game', { game_name: game.name, where: 'external' })}>{inner}</a>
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

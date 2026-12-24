import { Children, useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

// Tiles in one row that slides: arrows and dots move one tile at a time. `label` names the tiles
// for screen readers ("games"); how many show at once is set by grid-auto-columns in the styles.
export function SlidingRow({ label, id, as: Row = 'div', className = '', children, ...rest }) {
  const count = Children.count(children)
  const trackRef = useRef(null)
  const [first, setFirst] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  // How many scroll stops there are: one per tile, less the ones already in view.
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
  }, [count])

  function goTo(index) {
    const track = trackRef.current
    if (!track) return
    const target = Math.max(0, Math.min(stops - 1, index))
    track.scrollTo({ left: target * step(), behavior: 'smooth' })
  }

  return (
    <>
      <div className="cm-games-body">
        <Row id={id} className={`cm-games-track ${className}`.trim()} ref={trackRef} onScroll={onScroll} {...rest}>{children}</Row>
        {first > 0 && (
          <button type="button" className="cm-games-arrow is-prev" aria-label={`Previous ${label}`} onClick={() => goTo(first - 1)}><Icon name="chevron-left" /></button>
        )}
        {!atEnd && (
          <button type="button" className="cm-games-arrow is-next" aria-label={`More ${label}`} onClick={() => goTo(first + 1)}><Icon name="chevron" /></button>
        )}
      </div>
      <div className="cm-games-dots">
        {stops > 1 && Array.from({ length: stops }, (_, index) => (
          <button
            key={index}
            type="button"
            className={index === Math.min(first, stops - 1) ? 'is-active' : ''}
            aria-label={`Show ${label}, position ${index + 1} of ${stops}`}
            aria-current={index === Math.min(first, stops - 1) ? 'true' : undefined}
            onClick={() => goTo(index)}
          />
        ))}
      </div>
    </>
  )
}

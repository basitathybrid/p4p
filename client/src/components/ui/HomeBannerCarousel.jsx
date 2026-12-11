import { useEffect, useRef, useState } from 'react'
import config from '../../config'

// Banners the master account chose, sliding right to left on their own every few seconds.
// Players can swipe too; a swipe restarts the timer. Shows nothing when there are no banners.
// Under them, in bold, the community name the master account set (if any).

const SLIDE_MS = 5000

export function HomeBannerCarousel() {
  const [banners, setBanners] = useState([])
  const [communityName, setCommunityName] = useState('')
  const [current, setCurrent] = useState(0)
  const trackRef = useRef(null)
  const timerRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')
    fetch(config.REST_API.Banners.List, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (Array.isArray(data?.banners)) setBanners(data.banners)
        if (typeof data?.communityName === 'string') setCommunityName(data.communityName.trim())
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  function goTo(index, smooth = true) {
    const track = trackRef.current
    if (!track) return
    track.scrollTo({ left: index * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' })
  }

  // Keep the dots in step with swipes.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (track.clientWidth) setCurrent(Math.round(track.scrollLeft / track.clientWidth))
      })
    }
    track.addEventListener('scroll', onScroll, { passive: true })
    return () => { track.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [banners.length])

  // Slide on by itself; after the last banner it goes back to the first.
  useEffect(() => {
    if (banners.length < 2) return undefined
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      if (document.hidden) return
      goTo((current + 1) % banners.length)
    }, SLIDE_MS)
    return () => window.clearTimeout(timerRef.current)
  }, [current, banners.length])

  const nameBlock = communityName ? (
    <div className="cm-community">
      <strong className="cm-community-name">{communityName}</strong>
      <span className="cm-community-tag">Official Gaming Community</span>
    </div>
  ) : null

  if (!banners.length) return nameBlock

  return (
    <>
    <section className="cm-banners" aria-roledescription="carousel" aria-label="Featured">
      <div className="cm-banners-track" ref={trackRef}>
        {banners.map((banner, index) => (
          <div className="cm-banner" key={banner.id} aria-roledescription="slide" aria-label={`${index + 1} of ${banners.length}`}>
            <img src={config.REST_API.Banners.Image(banner.id, banner.version)} alt="" loading={index === 0 ? 'eager' : 'lazy'} draggable="false" />
          </div>
        ))}
      </div>
      {banners.length > 1 && (
        <div className="cm-banners-dots">
          {banners.map((banner, index) => (
            <button
              key={banner.id}
              type="button"
              className={index === current ? 'is-active' : ''}
              aria-label={`Show banner ${index + 1}`}
              aria-current={index === current ? 'true' : undefined}
              onClick={() => goTo(index)}
            />
          ))}
        </div>
      )}
    </section>
    {nameBlock}
    </>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import config from '../../config'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { useRefreshes } from '../../live'
import { CommunityName } from './CommunityName'

// Banners the master account chose, sliding right to left on their own every few seconds.
// Players can swipe too; a swipe restarts the timer. Shows nothing when there are no banners.
// Under them, in bold, the community name the master account set (if any).

const SLIDE_MS = 5000
// No scrolling for this long means a slide has finished.
const SETTLED_MS = 140

// The pictures are asked for in the way that lets the animation read them. Should a server not
// allow that, the picture is loaded the plain way and simply stays still.
function loadPlain({ currentTarget: image }) {
  if (!image.crossOrigin) return
  image.removeAttribute('crossorigin')
  image.setAttribute('src', image.src)
}

const wantsStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// The moving version of the banner, laid over its still picture. Only the banner on show
// moves, and the code for it is loaded when it is first needed. Players whose phone asks for
// less motion keep the still picture.
function BannerMotion({ src, ownScenes }) {
  const canvasRef = useRef(null)
  const [on, setOn] = useState(false)

  useEffect(() => {
    if (wantsStill()) return undefined
    let stop = null
    let gone = false
    import('../../bannerMotion/play')
      .then(({ animateBanner }) => {
        const canvas = canvasRef.current
        const image = canvas?.parentElement.querySelector('img')
        if (!gone && image) stop = animateBanner(canvas, image, () => setOn(true), ownScenes)
      })
      .catch(() => {})
    return () => { gone = true; stop?.() }
  }, [src, ownScenes])

  return <canvas ref={canvasRef} className={`cm-banner-motion${on ? ' is-on' : ''}`} aria-hidden="true" />
}

// The banner that was on show last, so it stays the same one when the player opens another page.
let lastShown = 0

// The same banner stays on the screen while the player goes from page to page. `onPage`: any page
// but home, where wide screens show it a little smaller and the name is left out.
export function HomeBannerCarousel({ onPage = false }) {
  const [remembered] = useState(() => recallCustomerData('banners'))
  const [banners, setBanners] = useState(remembered?.banners || [])
  const [communityName, setCommunityName] = useState(remembered?.communityName || '')
  const [ownScenes, setOwnScenes] = useState(remembered?.ownScenes === true)
  const [current, setCurrent] = useState(() => (lastShown < (remembered?.banners?.length || 0) ? lastShown : 0))
  // The banner that moves. It changes only after a slide has finished: the one leaving keeps moving
  // until it is out of sight, and the new one starts when the slide no longer needs the phone.
  const [moving, setMoving] = useState(current)
  const trackRef = useRef(null)
  const timerRef = useRef(null)
  const widthRef = useRef(0)
  const [drawnWidth, setDrawnWidth] = useState(0)

  const refreshes = useRefreshes()
  useEffect(() => {
    const controller = new AbortController()
    const token = window.localStorage.getItem('p4p_customer_token')
    fetch(config.REST_API.Banners.List, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!Array.isArray(data?.banners)) return
        const latest = { banners: data.banners, communityName: String(data.communityName || '').trim(), ownScenes: data.ownScenes === true }
        rememberCustomerData('banners', latest)
        // The same ones again: nothing on the screen moves.
        setBanners((now) => (JSON.stringify(now) === JSON.stringify(latest.banners) ? now : latest.banners))
        setCurrent((now) => Math.min(now, Math.max(0, latest.banners.length - 1)))
        setMoving((now) => Math.min(now, Math.max(0, latest.banners.length - 1)))
        setCommunityName(latest.communityName)
        setOwnScenes(latest.ownScenes)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [refreshes])

  function goTo(index, smooth = true) {
    const track = trackRef.current
    if (!track) return
    track.scrollTo({ left: index * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' })
  }

  // Start at the banner the player just saw on the page before.
  useLayoutEffect(() => { if (current) goTo(current, false) }, [])
  useEffect(() => { lastShown = current }, [current])

  // Wide screens show it bigger on the home page: when the size changes, keep the same banner in
  // view and draw its movement again, sharp at the new size.
  useLayoutEffect(() => {
    const width = trackRef.current?.clientWidth || 0
    if (widthRef.current && width && width !== widthRef.current) {
      goTo(current, false)
      setDrawnWidth(width)
    }
    widthRef.current = width
  }, [onPage, banners.length])
  // The same when the phone is turned or the window changes.
  useEffect(() => {
    let wait = 0
    const resized = () => {
      window.clearTimeout(wait)
      wait = window.setTimeout(() => {
        const width = trackRef.current?.clientWidth || 0
        if (!width || width === widthRef.current) return
        widthRef.current = width
        goTo(lastShown, false)
        setDrawnWidth(width)
      }, 200)
    }
    window.addEventListener('resize', resized)
    return () => { window.removeEventListener('resize', resized); window.clearTimeout(wait) }
  }, [])
  // A slide that was under way can carry on a little after that and stop between two banners.
  useEffect(() => {
    if (!drawnWidth) return undefined
    const settle = window.setTimeout(() => goTo(current, false), 80)
    return () => window.clearTimeout(settle)
  }, [drawnWidth])

  // Keep the dots in step with swipes.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined
    let frame = 0
    let settle = 0
    const onScroll = () => {
      window.clearTimeout(settle)
      settle = window.setTimeout(() => { if (track.clientWidth) setMoving(Math.round(track.scrollLeft / track.clientWidth)) }, SETTLED_MS)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (track.clientWidth) setCurrent(Math.round(track.scrollLeft / track.clientWidth))
      })
    }
    track.addEventListener('scroll', onScroll, { passive: true })
    return () => { track.removeEventListener('scroll', onScroll); window.clearTimeout(settle); cancelAnimationFrame(frame) }
  }, [banners.length])

  // Slide on by itself; after the last banner it goes back to the first.
  useEffect(() => {
    if (banners.length < 2) return undefined
    const wait = () => {
      window.clearTimeout(timerRef.current)
      if (!document.hidden) timerRef.current = window.setTimeout(() => goTo((current + 1) % banners.length), SLIDE_MS)
    }
    wait()
    // Pauses while the app is in the background and carries on when the player comes back.
    document.addEventListener('visibilitychange', wait)
    return () => { window.clearTimeout(timerRef.current); document.removeEventListener('visibilitychange', wait) }
  }, [current, banners.length, drawnWidth])

  const named = Boolean(communityName) && !onPage
  const nameBlock = named ? <CommunityName name={communityName} /> : null

  if (!banners.length) return nameBlock

  return (
    <>
    <section className={`cm-banners${onPage ? ' is-page' : ' is-home'}${named ? ' is-named' : ''}`} aria-roledescription="carousel" aria-label="Featured">
      <div className="cm-banners-track" ref={trackRef}>
        {banners.map((banner, index) => (
          <div className="cm-banner" key={banner.id} aria-roledescription="slide" aria-label={`${index + 1} of ${banners.length}`}>
            <img crossOrigin="anonymous" onError={loadPlain} src={config.REST_API.Banners.Image(banner.id, banner.version)} alt="" loading={index === 0 ? 'eager' : 'lazy'} draggable="false" />
            {index === moving && <BannerMotion key={`${drawnWidth}-${ownScenes}`} ownScenes={ownScenes} src={config.REST_API.Banners.Image(banner.id, banner.version)} />}
            {named && (
              <span className="cm-banner-blend" aria-hidden="true">
                <img crossOrigin="anonymous" onError={loadPlain} src={config.REST_API.Banners.Image(banner.id, banner.version)} alt="" loading={index === 0 ? 'eager' : 'lazy'} draggable="false" />
                <img className="is-mirror" crossOrigin="anonymous" onError={loadPlain} src={config.REST_API.Banners.Image(banner.id, banner.version)} alt="" loading={index === 0 ? 'eager' : 'lazy'} draggable="false" />
              </span>
            )}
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

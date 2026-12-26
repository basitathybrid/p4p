
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../assets/homepage.css'
import '../assets/homeExtras.css'

import dragon from '../assets/play4perks-extracted/dragon-carousel.jpg'
import queen from '../assets/play4perks-extracted/egyptian-queen-carousel.jpg'
import panda from '../assets/play4perks-extracted/panda-carousel.jpg'
import tigerKing from '../assets/slider/tiger-king.jpg'
import phoenix from '../assets/slider/phoenix.jpg'
import zeus from '../assets/slider/zeus.jpg'
import city from '../assets/play4perks-extracted/city-artwork.jpg'
import diamond from '../assets/play4perks-extracted/diamond-artwork.jpg'
import gift from '../assets/play4perks-extracted/gift-box-artwork.jpg'
import AnonymousSupportWidget from '../components/ui/AnonymousSupportWidget'
import { HOME_PATH } from '../routes'
import rulesPicture from '../assets/gold/rules.svg'
import { HOME_INFO, LAUNCH_AT } from '../data/homeInfo'
import { FULL_SCREEN, fillScale } from '../homeFit'
import { timeUntil } from '../tierWelcome'
import { HomeInfoPopup } from '../components/ui/HomeInfoPopup'
import { LaunchCountdown } from '../components/ui/LaunchCountdown'

// Slider pictures, in order. `focus` keeps the character in view when the
// wide picture is cropped to fit the card.
const games = [
  { name: 'Royal Queen', image: queen, focus: 'center' },
  { name: 'Golden Dragon', image: dragon, focus: 'center' },
  { name: 'Lucky Panda', image: panda, focus: 'center' },
  { name: 'Tiger King', image: tigerKing, focus: '45% 40%' },
  { name: 'Phoenix', image: phoenix, focus: '50% 40%' },
  { name: 'Zeus', image: zeus, focus: '35% 40%' },
]

export default function Home() {
  const [menuOpen, setMenuOpen] = useState(false)
  // Start on a random picture so each visit to the homepage looks different.
  const [activeGame, setActiveGame] = useState(() => Math.floor(Math.random() * games.length))
  const [launching, setLaunching] = useState(() => Boolean(timeUntil(LAUNCH_AT)))
  const [info, setInfo] = useState(null)
  const [full, setFull] = useState(() => window.matchMedia(FULL_SCREEN).matches)
  const [chatSlot, setChatSlot] = useState(null)
  const stageRef = useRef(null)
  const frameRef = useRef(null)
  const menuRef = useRef(null)
  const menuButtonRef = useRef(null)

  // The menu goes away on a tap anywhere else on the page, or with Esc. The button itself is
  // left out: its own click closes the menu.
  useEffect(() => {
    if (!menuOpen) return undefined
    const onPress = (event) => {
      if (menuRef.current?.contains(event.target) || menuButtonRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPress)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  useEffect(() => {
    const query = window.matchMedia(FULL_SCREEN)
    const onChange = () => setFull(query.matches)
    onChange()
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // Scale the whole frame down so the complete design always fits the
  // visible window (desktop, small/minimized windows, tablets and phones).
  useLayoutEffect(() => {
    const stage = stageRef.current
    const frame = frameRef.current
    if (!stage || !frame) return undefined

    const fill = () => {
      const { clientWidth: width, clientHeight: height } = stage
      if (!width || !height) return
      frame.style.minHeight = '0px'
      const heightAt = (drawnWidth) => {
        frame.style.width = `${drawnWidth}px`
        return frame.offsetHeight
      }
      const scale = fillScale({ width, height, heightAt })
      frame.style.width = `${width / scale}px`
      frame.style.minHeight = `${height / scale}px`
      stage.style.setProperty('--p4p-scale', String(scale))
    }

    const shrink = () => {
      const page = stage.parentElement
      const styles = getComputedStyle(page)
      const verticalPadding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom)
      const availableHeight = document.documentElement.clientHeight - verticalPadding
      const availableWidth = page.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight)

      // Measure the design's natural size (ignoring the min-height fill).
      frame.style.minHeight = '0px'
      const natural = frame.offsetHeight
      const naturalWidth = frame.offsetWidth

      // The landscape layout has a fixed design width, so it can be wider
      // than the screen and must shrink to fit sideways as well.
      const scale = Math.min(1, availableHeight / natural, availableWidth / naturalWidth)

      // Fill the free height when there is room; otherwise keep the natural
      // height so the scaled frame never runs under the chat button.
      frame.style.minHeight = scale < 1 ? '0px' : `${availableHeight}px`
      stage.style.setProperty('--p4p-scale', String(scale))
      stage.style.height = scale < 1 ? `${natural * scale}px` : ''
    }

    const fit = full ? fill : shrink
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    window.addEventListener('resize', fit)
    window.addEventListener('orientationchange', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      window.removeEventListener('orientationchange', fit)
      frame.style.width = ''
      frame.style.minHeight = ''
      stage.style.height = ''
    }
  }, [full])

  const previousGame = () => {
    setActiveGame((current) => (current - 1 + games.length) % games.length)
  }

  const nextGame = () => {
    setActiveGame((current) => (current + 1) % games.length)
  }

  return (
    <main className={`p4p-home${full ? ' is-full' : ''}`}>
      <div className="p4p-stage" ref={stageRef}>
      <div className="p4p-frame" ref={frameRef}>

        <header className="p4p-header">
          <button
            ref={menuButtonRef}
            className="p4p-menu-button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            <span /><span /><span /><span />
          </button>

          <Link to={HOME_PATH} className="p4p-brand">
            <img src="/images/p4p-logo.png" alt="Play4Perks" />
          </Link>

          <Link to="/rules" className="p4p-rules"><img src={rulesPicture} alt="" />Rules</Link>

          {/* Always there, so that it can also close smoothly; hidden it cannot be tapped or reached. */}
          <nav className={`p4p-menu${menuOpen ? ' is-open' : ''}`} ref={menuRef} aria-label="Account">
            <Link to="/signup">Create Account</Link>
            <Link to="/login">Sign In</Link>
          </nav>
        </header>

        <div className="p4p-actions">
          <Link to="/login" className="p4p-signin">Sign In</Link>
          <Link to="/signup" className="p4p-signup">Sign Up</Link>
        </div>

        <section className={`p4p-showcase${launching ? ' has-countdown' : ''}`} aria-label="Featured games and rewards">
        <svg className="p4p-lightning-art" viewBox="0 0 768 465" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <defs>
            <filter id="lightning-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
          </defs>
          <g fill="none" stroke="#b000ff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" opacity=".8" filter="url(#lightning-glow)">
            <path d="M-8 42 57 84 44 92 128 147 111 154 177 204" />
            <path d="M776 42 711 84 724 92 640 147 657 154 591 204" />
            <path d="M-10 220 65 230 52 241 132 265 119 276 187 292" />
            <path d="M778 220 703 230 716 241 636 265 649 276 581 292" />
          </g>
          <g fill="none" stroke="#ffb5ff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity=".92">
            <path d="M-8 42 57 84 44 92 128 147 111 154 177 204" />
            <path d="M776 42 711 84 724 92 640 147 657 154 591 204" />
            <path d="M-10 220 65 230 52 241 132 265 119 276 187 292" />
            <path d="M778 220 703 230 716 241 636 265 649 276 581 292" />
          </g>
        </svg>
        <section className="p4p-game-section">
          <div className="p4p-game-art">
            <button
              className="p4p-carousel-arrow p4p-arrow-left"
              onClick={previousGame}
              aria-label="Previous game"
            >
              ‹
            </button>

            <img
              className="p4p-side-art p4p-left-art"
              src={games[(activeGame + games.length - 1) % games.length].image}
              alt={games[(activeGame + games.length - 1) % games.length].name}
              style={{ objectPosition: games[(activeGame + games.length - 1) % games.length].focus }}
            />

            <img
              className="p4p-main-game"
              src={games[activeGame].image}
              alt={games[activeGame].name}
              style={{ objectPosition: games[activeGame].focus }}
            />

            <img
              className="p4p-side-art p4p-right-art"
              src={games[(activeGame + 1) % games.length].image}
              alt={games[(activeGame + 1) % games.length].name}
              style={{ objectPosition: games[(activeGame + 1) % games.length].focus }}
            />

            {!launching && <svg className="p4p-controller" viewBox="0 16 360 194" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="ctl-body" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#3a0d78" />
                  <stop offset="0.45" stopColor="#1c0544" />
                  <stop offset="1" stopColor="#0b0120" />
                </linearGradient>
                <linearGradient id="ctl-rim" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#ff7bff" />
                  <stop offset="0.5" stopColor="#b14dff" />
                  <stop offset="1" stopColor="#ff4fd8" />
                </linearGradient>
                <linearGradient id="ctl-shine" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffffff" stopOpacity=".38" />
                  <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="ctl-bumper" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#d65cff" />
                  <stop offset="1" stopColor="#5a12a8" />
                </linearGradient>
                <linearGradient id="ctl-dpad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#4a1a8c" />
                  <stop offset="1" stopColor="#1a0638" />
                </linearGradient>
                <radialGradient id="ctl-stick" cx="0.4" cy="0.35" r="0.75">
                  <stop offset="0" stopColor="#5b2aa6" />
                  <stop offset="0.6" stopColor="#24084d" />
                  <stop offset="1" stopColor="#0d0222" />
                </radialGradient>
                <linearGradient id="ctl-pad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#2b0a5e" />
                  <stop offset="1" stopColor="#12032c" />
                </linearGradient>
                <linearGradient id="ctl-lightbar" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#00e5ff" />
                  <stop offset="0.5" stopColor="#c86bff" />
                  <stop offset="1" stopColor="#ff4fd8" />
                </linearGradient>
              </defs>

              {/* Shoulder bumpers */}
              <path d="M58 52c8-16 30-26 62-26h22c6 0 9 6 6 11l-4 7H74c-7 0-12 3-16 8Z" fill="url(#ctl-bumper)" stroke="#ff9bff" strokeWidth="2" />
              <path d="M302 52c-8-16-30-26-62-26h-22c-6 0-9 6-6 11l4 7h70c7 0 12 3 16 8Z" fill="url(#ctl-bumper)" stroke="#ff9bff" strokeWidth="2" />

              {/* Body with grips */}
              <path
                d="M96 42c28-5 56-6 84-6s56 1 84 6c34 6 56 22 68 52 12 30 20 66 12 88-6 16-26 22-42 10-16-12-30-36-46-44-10-5-20-6-30-6h-92c-10 0-20 1-30 6-16 8-30 32-46 44-16 12-36 6-42-10-8-22 0-58 12-88 12-30 34-46 68-52Z"
                fill="url(#ctl-body)"
                stroke="url(#ctl-rim)"
                strokeWidth="5"
                strokeLinejoin="round"
              />
              {/* Gloss highlight */}
              <path d="M100 50c26-4 53-5 80-5s54 1 80 5c22 3 38 10 48 22-40-8-84-10-128-10s-88 2-128 10c10-12 26-19 48-22Z" fill="url(#ctl-shine)" />

              {/* Touchpad with light bar */}
              <rect x="146" y="52" width="68" height="40" rx="10" fill="url(#ctl-pad)" stroke="#9b4dff" strokeWidth="2" />
              <rect x="154" y="56" width="52" height="4" rx="2" fill="url(#ctl-lightbar)" />
              <path d="M150 78h60" stroke="#ffffff" strokeOpacity=".08" strokeWidth="10" strokeLinecap="round" />

              {/* Menu buttons and home button */}
              <rect x="126" y="66" width="12" height="6" rx="3" fill="#2a0a58" stroke="#d58bff" strokeWidth="1.5" />
              <rect x="222" y="66" width="12" height="6" rx="3" fill="#2a0a58" stroke="#d58bff" strokeWidth="1.5" />
              <circle cx="180" cy="106" r="8" fill="#14042e" stroke="url(#ctl-rim)" strokeWidth="2.5" />
              <circle cx="180" cy="106" r="3" fill="#ff8cff" />

              {/* D-pad */}
              <circle cx="92" cy="86" r="27" fill="#0d0222" stroke="#6b2bc0" strokeWidth="1.5" />
              <path
                d="M86 64h12a3 3 0 0 1 3 3v13h13a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3h-13v13a3 3 0 0 1-3 3H86a3 3 0 0 1-3-3V98H70a3 3 0 0 1-3-3V83a3 3 0 0 1 3-3h13V67a3 3 0 0 1 3-3Z"
                transform="translate(0 -3)"
                fill="url(#ctl-dpad)"
                stroke="#e07bff"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <g fill="#f3c8ff" opacity=".85">
                <path d="M92 66l-4 5h8Z" />
                <path d="M92 104l-4-5h8Z" />
                <path d="M73 86l5-4v8Z" />
                <path d="M111 86l-5-4v8Z" />
              </g>

              {/* Face buttons */}
              <circle cx="268" cy="86" r="27" fill="#0d0222" stroke="#6b2bc0" strokeWidth="1.5" />
              <g strokeWidth="2">
                <circle cx="268" cy="68" r="8.5" fill="#00b8d9" stroke="#8ff4ff" />
                <circle cx="286" cy="86" r="8.5" fill="#e0249a" stroke="#ff9fdc" />
                <circle cx="268" cy="104" r="8.5" fill="#55c21b" stroke="#c4ff8f" />
                <circle cx="250" cy="86" r="8.5" fill="#e59a00" stroke="#ffdc8a" />
              </g>
              <g fill="#ffffff" opacity=".55">
                <ellipse cx="266" cy="65" rx="3.5" ry="2" />
                <ellipse cx="284" cy="83" rx="3.5" ry="2" />
                <ellipse cx="266" cy="101" rx="3.5" ry="2" />
                <ellipse cx="248" cy="83" rx="3.5" ry="2" />
              </g>

              {/* Thumbsticks */}
              <g>
                <circle cx="136" cy="120" r="20" fill="#0a011c" stroke="#8a3cff" strokeWidth="2" />
                <circle cx="136" cy="120" r="14" fill="url(#ctl-stick)" stroke="#e07bff" strokeWidth="2" />
                <circle cx="136" cy="120" r="8" fill="none" stroke="#ffffff" strokeOpacity=".18" strokeWidth="2" />
                <circle cx="224" cy="120" r="20" fill="#0a011c" stroke="#8a3cff" strokeWidth="2" />
                <circle cx="224" cy="120" r="14" fill="url(#ctl-stick)" stroke="#e07bff" strokeWidth="2" />
                <circle cx="224" cy="120" r="8" fill="none" stroke="#ffffff" strokeOpacity=".18" strokeWidth="2" />
              </g>
            </svg>}

            <button
              className="p4p-carousel-arrow p4p-arrow-right"
              onClick={nextGame}
              aria-label="Next game"
            >
              ›
            </button>

            
          </div>

        </section>

        {launching && <LaunchCountdown at={LAUNCH_AT} onEnd={() => setLaunching(false)} />}

        <section className="p4p-support-art" aria-hidden="true">
          <img src={city} alt="" />
          <img src={diamond} alt="" />
        </section>
        </section>

        <section className="p4p-brand-message">
          <div className="p4p-wordmark">PLAY<span>4</span>PERKS</div>
          <p>PLAY <span>★</span> EARN <span>★</span> REDEEM</p>
        </section>

        <div className="p4p-room-id">
          <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
            <rect x="4" y="10" width="32" height="25" rx="4" /><path d="M16 13V6h8v7h-8" /><circle cx="14" cy="20" r="3" /><path d="M9 29c0-3 2-4.5 5-4.5s5 1.5 5 4.5M24 20h7M24 26h7" />
          </svg>
          <p>Reach out to your Gameroom Owners for their <b>Gameroom ID.</b></p>
        </div>

        <section className="p4p-features" aria-label="About Play4Perks">
          {HOME_INFO.map((item) => (
            <button type="button" className="p4p-feature-card" key={item.title} aria-haspopup="dialog" onClick={() => setInfo(item)}>
              <span aria-hidden="true">{item.icon}</span>
              <strong>{item.title}</strong>
            </button>
          ))}
          {/* Chat is the fourth box here, so no floating button covers the page. */}
          {full && <div className="p4p-chat-slot" ref={setChatSlot} />}
        </section>

        <Link to="/signup" className="p4p-gift-banner">
          <img src={gift} alt="Gift box" />
          <div>
            <h2>Get Started Today</h2>
            <p>Play your favorite games, earn perks and unlock exclusive rewards!</p>
          </div>
          <span className="p4p-gift-arrow">›</span>
        </Link>

      </div>
      </div>
      {info && <HomeInfoPopup info={info} onClose={() => setInfo(null)} />}
      <AnonymousSupportWidget boxed={full} slot={chatSlot} />
    </main>
  )
}

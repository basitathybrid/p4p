import { useEffect, useLayoutEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { allowed, gorillaVisits } from '../../gorilla/entrance'
import { forgetOpening, isJustOpened, onOpening } from '../../gorilla/opening'
import { isSoundShut, readySound, restSound } from '../../gorilla/sound'
import { askForGameRoom } from '../../roomChoice'
import { useRoomFeatures } from '../../roomFeatures'
import { gorillaGate } from '../../setupRules'

const FEATURES_MS = 2500 // for the switches of this game room to come
const VIDEO_MS = 9000 // slower than this: the other pop-ups go on, and he comes another time

const busy = () => document.hidden || document.querySelector('dialog[open], [aria-modal="true"]')
// The part of the banner that can be seen: on a phone on its side the bottom menu covers the rest.
function bannerPlace() {
  const rect = document.querySelector('.cm-banners.is-home .cm-banners-track')?.getBoundingClientRect()
  if (!rect) return null
  const menu = document.querySelector('.customer-bottom-bar')?.getBoundingClientRect()
  const bottom = menu?.height ? Math.min(rect.bottom, menu.top) : rect.bottom
  return { left: rect.left, top: rect.top, width: rect.width, bottom, height: bottom - rect.top }
}
const bannerIsThere = () => !document.querySelector('.global-loader') && [...document.querySelectorAll('.cm-banners.is-home img')].some((picture) => picture.complete && picture.naturalWidth)

// On Home, first of all: a player who opens the app already signed in chooses the game room first, and the gorilla king
// comes with that tap. Where the sound is still open from before, he leaps out of the banner and back into it at once.
// gorilla/opening.js knows when.
export function GorillaOpening() {
  const { features } = useRoomFeatures('customer')
  const known = Object.keys(features).length > 0
  const on = features.gorilla_show === true
  const navigate = useNavigate()
  const [visit, setVisit] = useState(0)
  useEffect(() => onOpening(() => setVisit((count) => count + 1)), [])

  // Before Home is painted, so it is not seen for a moment in front of the list.
  useLayoutEffect(() => {
    if (!isJustOpened()) return undefined
    const goOn = () => { forgetOpening(); gorillaGate.set(true) }
    if (known && (!on || !allowed())) { goOn(); return undefined }
    // Nothing was touched yet, so he would come without a sound. The player starts at the game room list, as after
    // signing in: the tap on the room brings him with his howl (the owner, 2027-01-01).
    const chooseRoom = () => { forgetOpening(); askForGameRoom(true); navigate('/customer/choose-room', { replace: true }) }
    if (known && isSoundShut()) { chooseRoom(); return undefined }
    gorillaGate.set(false)
    let gone = false
    let look = 0
    let loaded = null
    const giveUp = () => { gone = true; restSound(); clearInterval(look); loaded?.forget(); goOn() }
    const timer = setTimeout(giveUp, known ? VIDEO_MS : FEATURES_MS)
    if (known) {
      readySound().then(async (sound) => {
        if (gone) return
        if (!sound) { chooseRoom(); return }
        const { play, prepare } = await import('../../gorilla/show')
        const ready = { ...(await prepare()), play }
        if (gone) { ready.forget(); return }
        loaded = ready
        look = setInterval(() => {
          if (!bannerIsThere() || busy()) return
          gone = true
          clearInterval(look)
          clearTimeout(timer)
          gorillaVisits({ ready, from: bannerPlace() })
        }, 60)
      }).catch(() => { if (!gone) giveUp() })
    }
    return () => {
      clearTimeout(timer)
      if (gone) return
      gone = true
      restSound()
      clearInterval(look)
      loaded?.forget()
      gorillaGate.set(true)
    }
  }, [known, on, visit, navigate])

  return null
}

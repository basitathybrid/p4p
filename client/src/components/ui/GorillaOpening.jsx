import { useEffect, useState } from 'react'
import { allowed, gorillaVisits } from '../../gorilla/entrance'
import { forgetOpening, isJustOpened, onOpening } from '../../gorilla/opening'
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

// On Home, first of all: a player who opens the app already signed in sees the gorilla king leap out of the banner and
// back into it. Not after a tap on the room (he came out of its logo), nor when a page only loads again.
export function GorillaOpening() {
  const { features } = useRoomFeatures('customer')
  const known = Object.keys(features).length > 0
  const on = features.gorilla_show === true
  const [visit, setVisit] = useState(0)
  useEffect(() => onOpening(() => setVisit((count) => count + 1)), [])

  useEffect(() => {
    if (!isJustOpened()) return undefined
    const goOn = () => { forgetOpening(); gorillaGate.set(true) }
    if (known && (!on || !allowed())) { goOn(); return undefined }
    gorillaGate.set(false)
    let gone = false
    let look = 0
    let loaded = null
    const giveUp = () => { gone = true; clearInterval(look); loaded?.forget(); goOn() }
    const timer = setTimeout(giveUp, known ? VIDEO_MS : FEATURES_MS)
    if (known) {
      import('../../gorilla/show').then(async ({ play, prepare }) => {
        const ready = { ...(await prepare()), play }
        if (gone) { ready.forget(); return }
        loaded = ready
        look = setInterval(() => {
          if (!bannerIsThere() || busy()) return
          gone = true
          clearInterval(look)
          clearTimeout(timer)
          forgetOpening()
          gorillaVisits({ ready, from: bannerPlace() })
        }, 60)
      }).catch(() => { if (!gone) giveUp() })
    }
    return () => {
      clearTimeout(timer)
      if (gone) return
      gone = true
      clearInterval(look)
      loaded?.forget()
      gorillaGate.set(true)
    }
  }, [known, on, visit])

  return null
}

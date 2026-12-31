import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { allowed } from '../../gorilla/entrance'
import { FEATURES_MS, isJustOpened, startAtRoomList } from '../../gorilla/opening'
import { isSoundShut } from '../../gorilla/sound'
import { useRoomFeatures } from '../../roomFeatures'
import { GlobalLoader } from './GlobalLoader'

// Around the players' pages, for Home: a player of a game room with the gorilla who opens the app starts at the game room list, and nothing of
// Home is seen before it. The rest, and an app that was left open, is up to GorillaOpening.jsx.
export function StartAtRoomList({ home, children }) {
  const { features } = useRoomFeatures('customer')
  const navigate = useNavigate()
  const leaving = useRef(false)
  const [late, setLate] = useState(false)
  const known = Object.keys(features).length > 0
  const due = home && isJustOpened() && isSoundShut() && allowed()
  const go = due && known && features.gorilla_show === true
  const wait = due && !known && !late

  useLayoutEffect(() => {
    if (!go) { if (!home) leaving.current = false; return }
    leaving.current = true
    startAtRoomList(navigate)
  }, [go, home, navigate])
  useEffect(() => {
    if (!wait) return undefined
    const timer = setTimeout(setLate, FEATURES_MS, true)
    return () => clearTimeout(timer)
  }, [wait])

  return go || wait || (home && leaving.current) ? <GlobalLoader message="Loading..." /> : children
}

import { useRemembered } from '../../useRemembered'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import dragon from '../../assets/dragon/ask.png'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import config from '../../config'
import { requestJson } from '../pages/GameCredit'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import './AskAccountBanner.css'
import { useRefreshes } from '../../live'

// Home page, under the Daily Spin: the way to the Request a Game Account form, and to the logins
// once the staff approved an account.
export function AskAccountBanner() {
  const { features } = useRoomFeatures('customer')
  const on = isPathOn(features, '/customer/request-account')
  const [logins, setLogins] = useRemembered('gameLogins', [])
  const refreshes = useRefreshes()
  useEffect(() => {
    if (!on) return undefined
    let gone = false
    const load = () => { if (!document.hidden) requestJson(config.REST_API.GameAccounts.Logins, 'customer').then((data) => { if (!gone) setLogins(data.logins) }).catch(() => {}) }
    load()
    return () => { gone = true }
  }, [on, refreshes, setLogins])
  if (!on) return null
  return (
    <div className="ask-account-home">
      <Link to="/customer/request-account" className="ask-account">
        <img src={dragon} alt="" width="640" height="440" className="ask-account-dragon" />
        <span className="ask-account-copy">
          <span className="ask-account-words">
            <b>Need an account</b> <small>for your</small> <strong>favorite game?</strong>
          </span>
          <span className="ask-account-go">Ask here <Icon name="chevron" /></span>
        </span>
      </Link>
      {logins.length > 0 && (
        <Link to="/customer/game-logins" className="game-logins-link">
          <TilePicture name="complete" />
          <span><b>My Game Logins</b><small>{[...new Set(logins.map((login) => login.game))].join(', ')}</small></span>
          <Icon name="chevron" />
        </Link>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useRemembered } from '../../useRemembered'
import config from '../../config'
import { PROMO_PICTURES, endedText, mineText, offerText, promoState } from '../../promos'
import { useBefore } from '../../liveliness'
import { useRoomFeatures } from '../../roomFeatures'
import { ChampionshipBanner } from './ChampionshipBanner'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import './PromoCard.css'
import { useRefreshes } from '../../live'

const RELOAD_MS = 60000

// The home page asks from two places at once: one question is enough.
let asking = null
function askPromos() {
  asking ||= fetch(config.REST_API.Promos.Me, { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
    .then(async (response) => ({ ok: response.ok, status: response.status, data: response.ok ? await response.json() : null }))
    .finally(() => { asking = null })
  return asking
}

// The promos that are on, for the player: { promos: null until loaded, championship, reload }. Places and the
// player's own result are read again every minute while the page is open.
export function useMyPromos(enabled) {
  const [promos, setPromos] = useRemembered('promos')
  const [championship, setChampionship] = useRemembered('championship')
  const refreshes = useRefreshes()
  const reload = useCallback(() => askPromos()
    .then((response) => {
      if (response.ok) {
        setPromos(response.data.promos)
        setChampionship(response.data.championship || null)
      }
      // 403: Promos is switched off for this game room.
      else if (response.status === 403) { setPromos([]); setChampionship(null) }
      else throw new Error('Unable to load promos.')
    })
    // Shown as "none" the first time; later a failed check keeps what is on screen.
    .catch(() => setPromos((current) => current || [])), [setPromos, setChampionship])
  useEffect(() => {
    if (!enabled) return undefined
    reload()
    const timer = setInterval(() => { if (!document.hidden) reload() }, RELOAD_MS)
    return () => clearInterval(timer)
  }, [enabled, reload, refreshes])
  return { promos: enabled ? promos : null, championship: enabled ? championship : null, reload }
}

export function PromoCard({ promo, onOver, detailed = false }) {
  const [now, setNow] = useState(() => Date.now())
  const over = useRef(onOver)
  over.current = onOver
  const timed = promo.kind === 'happy_hour'
  const state = promoState(promo, now)
  const offer = offerText(promo)
  const mine = mineText(promo)
  const spotsChanged = useBefore(timed ? null : state.label) !== null

  useEffect(() => {
    if (!timed) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [timed])
  // The hour is over: ask for the next one.
  useEffect(() => { if (state.over) over.current?.() }, [state.over])

  // The staff's own picture, if any, goes behind the text.
  const look = promo.picture
    ? { className: ' promo-backed', style: { '--promo-picture': `url("${config.REST_API.Promos.Image(promo.kind, promo.picture)}")` } }
    : { className: '' }

  const content = (
    <>
      <TilePicture name={PROMO_PICTURES[promo.kind]} className={`promo-picture${promo.kind === 'first_players' ? ' is-megaphone' : ''}`} />
      <span className="promo-copy">
        <small className="promo-alert">Promo Alert!</small>
        <strong>{offer.title}</strong>
        <span>{offer.text}</span>
        {detailed && offer.often && <span>{offer.often}</span>}
        <b key={timed ? undefined : state.label} className={`promo-state is-${state.tone}${spotsChanged ? ' is-changed' : ''}`}>{state.label}</b>
        {state.percent !== null && <span className="promo-bar" aria-hidden="true"><i style={{ width: `${state.percent}%` }} /></span>}
        {mine && <span className={`promo-mine is-${mine.tone}`}>{mine.tone === 'ok' && <Icon name="check" />}{mine.text}</span>}
      </span>
    </>
  )
  return detailed
    ? <section className={`promo-card is-detailed${look.className}`} style={look.style} aria-label={offer.title}>{content}</section>
    : <Link to="/customer/promos" className={`promo-card${look.className}`} style={look.style}>{content}<Icon name="chevron" className="promo-go" /></Link>
}

// For a day after a promo has ended.
function EndedPromoCard({ promo }) {
  const { title, text } = endedText(promo)
  return (
    <section className="promo-card is-ended" aria-label={title}>
      <TilePicture name={PROMO_PICTURES[promo.kind]} className="promo-picture" />
      <span className="promo-copy"><strong>{title}</strong><span>{text}</span></span>
    </section>
  )
}

// At the very top of the player's home page while the Referral Championship is on.
export function ChampionshipHome() {
  const { features } = useRoomFeatures('customer')
  const { championship } = useMyPromos(features.promos === true || features.promo_ended === true)
  return championship && <ChampionshipBanner championship={championship} />
}

// On the player's home page: one card for each promo that is on or has just ended, else nothing.
export function PromoHomeCards() {
  const { features } = useRoomFeatures('customer')
  const { promos, reload } = useMyPromos(features.promos === true || features.promo_ended === true)
  if (!promos?.length) return null
  return <div className="promo-home">{promos.map((promo) => (promo.ended ? <EndedPromoCard key={promo.kind} promo={promo} /> : <PromoCard key={promo.kind} promo={promo} onOver={reload} />))}</div>
}

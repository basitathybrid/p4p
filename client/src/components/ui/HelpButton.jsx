import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import config from '../../config'
import { helpTopics } from '../../helpTopics'
import { useRoomFeatures, isOn } from '../../roomFeatures'
import { Icon } from './Icon'
import { TilePicture } from './PageTitle'
import { TierPicture } from './TierPicture'
import { Popup } from './Popup'
import './HelpButton.css'

const read = (url) => fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
  .then((response) => (response.ok ? response.json() : null))
  .catch(() => null)

// This game room's own claim day, rates and tiers. What cannot be read is left out of the texts.
async function loadFacts() {
  const [credit, cashback] = await Promise.all([read(config.REST_API.GameCredit.Me), read(config.REST_API.Cashback.Me)])
  const amounts = (credit?.options || []).map((option) => option.amount)
  return {
    claimDay: credit?.claim?.day, smallest: amounts.length ? Math.min(...amounts) : null, pointsPerDollar: credit?.pointsPerDollar ?? cashback?.pointsPerDollar,
    steps: cashback?.current?.steps, days: cashback?.current?.days,
  }
}

const Picture = ({ name }) => (name.startsWith('tier-') ? <TierPicture tier={name.slice(5)} className="help-tier" /> : <TilePicture name={name} />)

function Topic({ topic, onBack }) {
  const backRef = useRef(null)
  useEffect(() => { backRef.current?.focus({ preventScroll: true }) }, [])
  return (
    <div className="help-topic">
      <button type="button" ref={backRef} className="help-back" onClick={onBack}><Icon name="chevron" /> Back</button>
      <h2 id="help-title"><span>{topic.title}</span></h2>
      <p className="help-lead">{topic.short}</p>
      <div className="help-flow" aria-hidden="true">
        {topic.flow.map((name, index) => <span key={name} style={{ '--i': index }}>{index > 0 && <Icon name="chevron" />}<Picture name={name} /></span>)}
      </div>
      <ol className="help-steps">{topic.steps.map((step) => <li key={step}><span>{step}</span></li>)}</ol>
      {topic.link && <Link to={topic.link.to} className="help-go">{topic.link.label} <Icon name="chevron" /></Link>}
    </div>
  )
}

function HelpMenu({ onClose }) {
  const { features } = useRoomFeatures('customer')
  const [facts, setFacts] = useState({})
  const [openId, setOpenId] = useState(null)
  useEffect(() => { loadFacts().then(setFacts) }, [])
  const topics = helpTopics(facts, (key) => isOn(features, key))
  const open = topics.find((topic) => topic.id === openId)
  return (
    <Popup className="help-popup" labelledBy="help-title" onClose={onClose}>
      {open ? <Topic topic={open} onBack={() => setOpenId(null)} /> : (
        <>
          <h2 id="help-title"><span>How It Works</span></h2>
          <p className="help-lead">Tap a box to learn more.</p>
          <ul className="help-tiles">
            {topics.map((topic) => (
              <li key={topic.id}>
                <button type="button" onClick={() => setOpenId(topic.id)}><Picture name={topic.picture} /><strong>{topic.title}</strong><small>{topic.short}</small></button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="help-terms">18+ only. Terms apply.</p>
    </Popup>
  )
}

// Help, beside the bell in the players' header.
export function HelpButton() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false) }, [pathname])
  return (
    <span className="notification-wrap help-wrap">
      <button type="button" className="header-icon help-button" aria-label="Help: how it works" aria-haspopup="dialog" onClick={() => setOpen(true)}><b aria-hidden="true">Help</b></button>
      {open && <HelpMenu onClose={() => setOpen(false)} />}
    </span>
  )
}

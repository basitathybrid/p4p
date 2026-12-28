import { useEffect, useId, useMemo, useState } from 'react'
import config from '../../config'
import { initials } from '../../initials'
import { nameLines, passLink, qrDrawing, socialLink } from '../../perkPass'
import { shareText } from '../../referrals'
import { useRemembered } from '../../useRemembered'
import { requestJson } from '../pages/GameCredit'
import lion from '../../assets/perk-lion.svg'
import logo from '../../assets/play4perks-icon.png'
import { PictureButton } from './PictureButton'
import { Popup } from './Popup'
import './PerkPass.css'

// Everything on the card is drawn (SVG), not a picture, so it is sharp on every screen.
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }

const Crown = ({ paint }) => (
  <path fill={paint} d="M3 24 0 8l9.5 7L16.5 0 24 15l9-7-3 16zM3.5 26h26v3.6h-26zM0 3.6a2.4 2.4 0 1 0 4.8 0 2.4 2.4 0 0 0-4.8 0zM28.6 3.6a2.4 2.4 0 1 0 4.8 0 2.4 2.4 0 0 0-4.8 0z" />
)

function Gold({ id }) {
  return <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset=".45" stopColor="#ffc93c" /><stop offset=".55" stopColor="#e2930f" /><stop offset="1" stopColor="#ffdf73" /></linearGradient>
}

function Title() {
  const id = useId()
  return (
    <svg className="pp-title" viewBox="0 0 420 92" role="img" aria-label="Perk Pass, member access">
      <defs>
        <Gold id={`${id}g`} />
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset=".48" stopColor="#cfd3e2" /><stop offset=".55" stopColor="#8e93ab" /><stop offset="1" stopColor="#f3f4fb" /></linearGradient>
        <linearGradient id={`${id}l`}><stop offset="0" stopColor="#ffc93c" stopOpacity="0" /><stop offset="1" stopColor="#ffc93c" /></linearGradient>
      </defs>
      <g transform="translate(186 0) scale(.98 .84)"><Crown paint={`url(#${id}g)`} /></g>
      <g transform="translate(210 66) skewX(-14)" fontSize="50" fontWeight="800" letterSpacing="-.5" stroke="#140325" strokeWidth="5" paintOrder="stroke" strokeLinejoin="round">
        <text x="-6" textAnchor="end" textLength="168" lengthAdjust="spacingAndGlyphs" fill={`url(#${id}s)`}>PERK</text>
        <text x="6" textLength="168" lengthAdjust="spacingAndGlyphs" fill={`url(#${id}g)`}>PASS</text>
      </g>
      <text x="210" y="88" textAnchor="middle" fill="#fff" fontSize="13.5" fontWeight="600" textLength="196">MEMBER ACCESS</text>
      <path d="M30 83.5h70" stroke={`url(#${id}l)`} strokeWidth="1.6" transform="translate(0 .01) rotate(.01)" />
      <path d="M30 83.5h70" stroke={`url(#${id}l)`} strokeWidth="1.6" transform="translate(420 .01) scale(-1 1) rotate(.01)" />
    </svg>
  )
}

// The clip and the strap the card hangs from.
function Strap() {
  const id = useId()
  return (
    <svg className="pp-strap" viewBox="0 0 90 58" aria-hidden="true">
      <defs><Gold id={id} /></defs>
      <path d="M26 0h38v22H26z" fill="#3b1470" /><path d="M31 0h2v22h-2zM57 0h2v22h-2z" fill="#a562ff" opacity=".6" />
      <path d="M22 16h46a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4z" fill={`url(#${id})`} />
      <path d="M37 28h16v7a8 8 0 0 1-16 0z" fill="none" stroke={`url(#${id})`} strokeWidth="3.5" />
      <path d="M36 40h18v13a5 5 0 0 1-5 5h-8a5 5 0 0 1-5-5z" fill={`url(#${id})`} /><path d="M41 45h8" stroke="#7a4a05" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

const TIER_PAINT = {
  Bronze: ['#ffd0a1', '#c26f2e', '#6b3410'], Silver: ['#ffffff', '#a9afc4', '#565c74'],
  Gold: ['#fff3b0', '#f0ab1f', '#7d4c04'], Diamond: ['#e6fbff', '#5cc8f2', '#1c5f96'],
}
const LEAVES = [[7, 47, -62], [3.5, 39, -78], [2.5, 30, -94], [4, 21, -112], [8.5, 13, -132]]

const Laurel = () => (
  <svg className="pp-laurel" viewBox="0 0 26 56" aria-hidden="true">
    <path d="M20 53C8 47 3 34 9 14" {...line} strokeWidth="1.3" />
    {LEAVES.map(([x, y, turn]) => <g key={y} fill="currentColor"><path transform={`translate(${x + 2} ${y}) rotate(${turn + 90}) scale(.92)`} d="M0 0C-5-2-7-7-5-11-1-9 1-5 0 0z" /><path transform={`translate(${x + 4} ${y}) rotate(${turn + 90}) scale(.82)`} d="M0 0C5-2 8-6 7-11 2-9 0-5 0 0z" /></g>)}
  </svg>
)

function TierBadge({ tier }) {
  const id = useId()
  const [light, middle, dark] = TIER_PAINT[tier] || TIER_PAINT.Bronze
  return (
    <div className="pp-tier" style={{ '--light': light, '--middle': middle, '--dark': dark }}>
      <Laurel />
      <span className="pp-tier-name">{tier} Member</span>
      <svg className="pp-tier-star" viewBox="0 0 48 52" aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={light} /><stop offset=".5" stopColor={middle} /><stop offset="1" stopColor={dark} /></linearGradient></defs>
        <path d="M24 1.5 46 14v24L24 50.5 2 38V14z" fill={`url(#${id})`} stroke={light} strokeWidth="1.5" />
        <path d="M24 7 41 16.7v18.6L24 45 7 35.3V16.7z" fill={dark} opacity=".65" />
        <path d="m24 13 3.9 8.4 9.1 1.1-6.7 6.3 1.7 9.1L24 33.4l-8 4.5 1.7-9.1-6.7-6.3 9.1-1.1z" fill={light} />
      </svg>
      <Laurel />
    </div>
  )
}

function QrCode({ text, label }) {
  const { size, squares, eyes, logo: middle } = useMemo(() => qrDrawing(text), [text])
  return (
    <svg className="pp-qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={label}>
      <rect x="-3" y="-3" width={size + 6} height={size + 6} rx="3" fill="#fff" />
      <path d={squares} fill="#0d0118" shapeRendering="crispEdges" />
      {eyes.map(([x, y]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`} fill="#0d0118">
          <path fillRule="evenodd" d="M1.5 0h4A1.5 1.5 0 0 1 7 1.5v4A1.5 1.5 0 0 1 5.5 7h-4A1.5 1.5 0 0 1 0 5.5v-4A1.5 1.5 0 0 1 1.5 0zM1.5 1a.5.5 0 0 0-.5.5v4a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 .5-.5v-4a.5.5 0 0 0-.5-.5z" />
          <rect x="2" y="2" width="3" height="3" rx=".6" />
        </g>
      ))}
      <image href={logo} x={middle.at + 0.3} y={middle.at + 0.3} width={middle.wide - 0.6} height={middle.wide - 0.6} />
    </svg>
  )
}

const PICTURES = {
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.2-1.2" />,
  share: <path d="M12 15V3.5M8 7l4-3.5L16 7M7.5 10.5H5.5v10h13v-10h-2" />,
  user: <><circle cx="12" cy="8" r="4.2" /><path d="M4 20.5c.5-4.5 3.5-6.5 8-6.5s7.5 2 8 6.5z" /></>,
  phone: <path d="M6.5 3.5 9.5 4l1.3 4-2 1.7a12 12 0 0 0 5.5 5.5l1.7-2 4 1.3.5 3c0 1.7-1 3-2.7 3C10.5 20 4 13.5 3.5 6.2c0-1.7 1.3-2.7 3-2.7z" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 7 8.5-7" /></>,
  card: <><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><circle cx="8" cy="10.5" r="1.9" /><path d="M4.8 16c.3-1.9 1.5-2.7 3.2-2.7s2.9.8 3.2 2.7M14.5 9.5h4M14.5 13h4" /></>,
  mobile: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.2" /><path d="M10.5 18.5h3" /></>,
  friends: <><circle cx="12" cy="7.5" r="3.2" /><circle cx="5" cy="9.5" r="2.3" /><path d="M6.5 18c.3-3.6 2.3-5.2 5.5-5.2 1.2 0 2.2.2 3 .7M1.5 17c.1-2.6 1.3-4 3.6-4M17.3 8.2a2.3 2.3 0 1 0-1.2-3.2" /><circle cx="18.5" cy="17" r="4" fill="currentColor" stroke="none" /><path d="M18.5 15v4M16.5 17h4" stroke="#1a0836" /></>,
  arrow: <path d="m9 5 7 7-7 7" />,
}
const Drawing = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true" {...line}>{PICTURES[name]}</svg>

const SITES = [
  { key: 'facebook', name: 'Facebook', hint: 'Your name or the link to your page', picture: <path fill="currentColor" d="M13.6 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.6V21z" /> },
  { key: 'instagram', name: 'Instagram', hint: '@yourname', picture: <g {...line}><rect x="4.5" y="4.5" width="15" height="15" rx="4.5" /><circle cx="12" cy="12" r="3.6" /><circle cx="16.3" cy="7.7" r=".6" fill="currentColor" /></g> },
  { key: 'telegram', name: 'Telegram', hint: '@yourname', picture: <path fill="currentColor" d="M20.6 4.3 3.4 11c-1 .4-1 1.1-.2 1.4l4.3 1.4 1.7 5.2c.2.6.4.7.9.3l2.5-2.2 4.3 3.2c.8.5 1.3.2 1.5-.7l2.9-13.9c.3-1.2-.2-1.7-.7-1.4zM8.5 13.5l8.8-5.6-7.1 6.7-.3 2.9z" /> },
]

function SocialForm({ application, onSaved, onClose }) {
  const [links, setLinks] = useState(() => Object.fromEntries(SITES.map(({ key }) => [key, application?.[key] || ''])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const data = await requestJson(config.REST_API.Customer.SocialLinks, 'customer', { method: 'PUT', body: JSON.stringify(links) })
      onSaved(data.links)
      onClose()
    } catch (problem) {
      setError(problem.message)
      setSaving(false)
    }
  }
  return (
    <Popup className="pp-form" labelledBy="pp-form-title" onClose={onClose}>
      <h2 id="pp-form-title">Social links</h2>
      <p>Optional. Only you and your game room’s staff see them.</p>
      <form onSubmit={save}>
        {SITES.map(({ key, name, hint }) => (
          <label key={key}>{name}
            <input value={links[key]} maxLength={200} placeholder={hint} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck="false" disabled={saving} onChange={(event) => setLinks((current) => ({ ...current, [key]: event.target.value }))} />
          </label>
        ))}
        {error && <p className="pp-error" role="alert">{error}</p>}
        <button type="submit" className="pp-save" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </form>
    </Popup>
  )
}

function ShareButtons({ link, pass }) {
  const [copied, setCopied] = useState(false)
  const text = pass.referrals ? shareText(link, pass.friendReward) : `Join me on Play4Perks: ${link}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(link) } catch { window.prompt('Copy this:', link); return }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }
  // Computers without a share menu copy the link instead.
  const share = () => (navigator.share ? navigator.share({ text }).catch(() => { /* closed again */ }) : copy())
  return (
    <div className="pp-share">
      <h3>{pass.referrals ? 'Member referral' : 'Invite a friend'}</h3>
      <button type="button" className="pp-copy" onClick={copy}><Drawing name="link" /><span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span></button>
      <button type="button" className="pp-send" onClick={share}><Drawing name="share" /><span>Share</span></button>
    </div>
  )
}

export function PerkPass({ application, tier, profileImage }) {
  const [pass, setPass] = useRemembered('perk-pass')
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState('')
  const [saved, setSaved] = useState(null)
  useEffect(() => {
    requestJson(config.REST_API.Customer.PerkPass, 'customer').then((data) => { setPass(data); setFailed(false) }).catch(() => setFailed(true))
  }, [setPass])

  const player = { ...application, ...saved }
  const [first, rest] = nameLines(player.name)
  const link = pass && passLink(window.location.origin, pass)
  // The longest part of a name decides its size, so it always fits on its line.
  const fit = (text) => ({ '--letters': Math.max(6, text.length) })

  return (
    <div className="pp">
      <Strap />
      <section className="pp-card" aria-label="Perk Pass">
        <i className="pp-corner is-top" /><i className="pp-corner is-left" /><i className="pp-corner is-right" />
        <span className="pp-slot" aria-hidden="true" />
        <img className="pp-lion" src={lion} alt="" />
        <Title />
        <div className="pp-member">
          <PictureButton hasPicture={Boolean(profileImage)} className="pp-photo">{profileImage ? <img src={profileImage} alt="" /> : initials(player.name)}</PictureButton>
          <div className="pp-who">
            <h2 aria-label={player.name || 'Member'}>
              <span className="is-first" style={fit(first)}>{first}</span>
              {rest && <span className="is-rest" style={fit(rest)}>{rest}</span>}
            </h2>
            <TierBadge tier={tier} />
          </div>
        </div>
        <div className="pp-invite">
          <div className="pp-earn"><Drawing name="friends" /><b>{pass && !pass.referrals ? <>Play<br />together</> : <>Refer<br />&amp; earn</>}</b></div>
          {link
            ? <button type="button" className="pp-qr-button" aria-label="Show my QR code bigger" onClick={() => setOpen('qr')}><QrCode text={link} label="My QR code" /></button>
            : <span className="pp-qr-button is-empty">{failed ? 'No connection' : ''}</span>}
          {link ? <ShareButtons link={link} pass={pass} /> : <div className="pp-share" />}
        </div>
      </section>

      <div className="pp-details">
        <dl className="pp-box pp-rows">
          <div><dt><Drawing name="user" />Name</dt><dd>{player.name || '—'}</dd></div>
          <div><dt><Drawing name="phone" />Phone Number</dt><dd>{player.phone || '—'}</dd></div>
          <div><dt><Drawing name="mail" />Email Address</dt><dd>{player.email || '—'}</dd></div>
        </dl>
        <section className="pp-box pp-social" aria-label="Social links">
          <h3><Drawing name="link" />Social Links</h3>
          <div>
            {SITES.map(({ key, name, picture }) => {
              const address = socialLink(key, player[key])
              const content = <svg viewBox="0 0 24 24" aria-hidden="true">{picture}</svg>
              const className = `pp-site is-${key}${player[key] ? '' : ' is-empty'}`
              return address
                ? <a key={key} className={className} href={address} target="_blank" rel="noopener noreferrer" aria-label={`Open my ${name}`}>{content}</a>
                : <button key={key} type="button" className={className} aria-label={player[key] ? `${name}: ${player[key]}. Change` : `Add ${name}`} onClick={() => setOpen('social')}>{content}</button>
            })}
          </div>
          <button type="button" className="pp-social-more" aria-label="Change my social links" onClick={() => setOpen('social')}><Drawing name="arrow" /></button>
        </section>
        <dl className="pp-box pp-ids">
          <div><Drawing name="card" /><span><dt>Player ID</dt><dd>{player.playerId || '—'}</dd></span></div>
          <div><Drawing name="mobile" /><span><dt>Mobile ID</dt><dd>{player.playerMobileId || '—'}</dd></span></div>
        </dl>
      </div>

      {open === 'social' && <SocialForm application={player} onSaved={setSaved} onClose={() => setOpen('')} />}
      {open === 'qr' && (
        <Popup className="pp-big" labelledBy="pp-big-title" onClose={() => setOpen('')}>
          <h2 id="pp-big-title">{first}’s Perk Pass</h2>
          <QrCode text={link} label="My QR code" />
          <p>A friend can scan this with their phone’s camera to join your game room.</p>
        </Popup>
      )}
    </div>
  )
}

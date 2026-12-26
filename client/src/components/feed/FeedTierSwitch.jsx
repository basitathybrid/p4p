import { useEffect, useState } from 'react'
import { feedRequest } from '../../feedApi'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { initials } from '../../initials'
import { FeedPicture } from './FeedPicture'
import { TierTag } from './Feed'

const ROLE = 'customer'

// Settings: the player decides if their tier is shown next to their name in the feed.
// Not there while the Community Feed is switched off for the room.
export function FeedTierSwitch({ name, photo }) {
  const { features } = useRoomFeatures(ROLE)
  return isOn(features, 'community_feed') ? <TierSwitchCard name={name} photo={photo} /> : null
}

function TierSwitchCard({ name, photo }) {
  const [setting, setSetting] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    feedRequest(ROLE, '/my-tier').then((data) => { if (alive) setSetting(data) }).catch(() => {})
    return () => { alive = false }
  }, [])

  // Players who are not approved yet have no feed, so nothing to set.
  if (!setting) return null

  async function change(showTier) {
    setSaving(true)
    setError('')
    try {
      setSetting(await feedRequest(ROLE, '/my-tier', { method: 'PUT', body: { showTier } }))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="account-settings-card">
      <div className="account-settings-card-title">
        <h2><FeedPicture name="community" />Community Feed</h2>
        <p>Choose if other members see your tier next to your name.</p>
      </div>
      <label className="feed-tier-switch">
        <span>Show my tier</span>
        <input type="checkbox" role="switch" checked={setting.showTier} disabled={saving} onChange={(event) => change(event.target.checked)} />
        <i aria-hidden="true" />
        <em>{setting.showTier ? 'On' : 'Off'}</em>
      </label>
      <div className="feed-tier-preview">
        <small>Others see</small>
        <span className="feed-avatar feed-avatar-sm" aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials(name, '')}</span>
        <b>{shortName(name)}</b>
        {setting.showTier && <TierTag tier={setting.tier} />}
      </div>
      {error && <p className="feed-error" role="alert">{error}</p>}
    </section>
  )
}

// "Sara Khan" -> "Sara K.", as the server shows members in the feed.
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0] || 'Member'
}

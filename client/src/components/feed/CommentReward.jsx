import { Icon } from '../ui/Icon'
import { TilePicture } from '../ui/PageTitle'
import { offerText, rewardView } from '../../commentReward'
import { useCountdown } from '../../useCountdown'
import './CommentReward.css'

// The reward on a community post, for players and staff.
export function CommentReward({ reward }) {
  const { open, state, percent, mine } = rewardView(useCountdown(reward))
  return (
    <section className={`feed-reward${open ? '' : ' is-over'}`} aria-label="Reward for commenting">
      <TilePicture name="rewards" className="feed-reward-picture" />
      <div className="feed-reward-copy">
        <strong>{offerText(reward)}</strong>
        {open && <span className="feed-reward-bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>}
        <span className="feed-reward-state">{state}</span>
        {mine && <span className={`feed-reward-mine is-${mine.tone}`} role="status">{mine.tone === 'ok' && <Icon name="check" />}{mine.text}</span>}
      </div>
    </section>
  )
}

import { Icon } from './Icon'
import { welcomeName, welcomeTier } from '../../tierWelcome'

// The words of the player's membership label. Diamond members get sparkles, which need the
// class from memberClass on the label itself.
export const memberClass = ({ tier, welcome }) =>
  `cm-member${welcome ? ' is-welcome' : ''}${(welcome ? welcomeTier(welcome) : tier) === 'Diamond' ? ' has-sparkles' : ''}`

export function MemberLabel({ tier, welcome }) {
  return (
    <>
      <Icon name="star" /> {welcome ? `${welcomeTier(welcome)} Member · ${welcomeName(welcome)}` : `${tier} Member`}
      {(welcome ? welcomeTier(welcome) : tier) === 'Diamond' && <span className="member-sparkles" aria-hidden="true"><i /><i /><i /></span>}
    </>
  )
}

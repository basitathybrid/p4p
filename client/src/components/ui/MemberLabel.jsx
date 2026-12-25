import { Icon } from './Icon'

// The words of the player's membership label. Diamond members get sparkles, which need the
// class from memberClass on the label itself.
export const memberClass = ({ tier, welcome }) =>
  `cm-member${welcome ? ' is-welcome' : ''}${welcome || tier === 'Diamond' ? ' has-sparkles' : ''}`

export function MemberLabel({ tier, welcome }) {
  return (
    <>
      <Icon name="star" /> {welcome ? 'Diamond Member · Welcome Month' : `${tier} Member`}
      {(welcome || tier === 'Diamond') && <span className="member-sparkles" aria-hidden="true"><i /><i /><i /></span>}
    </>
  )
}

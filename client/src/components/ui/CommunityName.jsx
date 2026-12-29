import { nameParts } from '../../communityName'

// The community name the master account set, under the banners (and in that page's preview).
export function CommunityName({ name }) {
  const { words, length } = nameParts(name)
  return (
    <div className="cm-community">
      <strong className="cm-community-name" style={{ '--letters': length }}>
        {words.map(({ text, look }, index) => <span key={index}>{index > 0 && ' '}<span className={`is-${look}`}>{text}</span></span>)}
      </strong>
      <span className="cm-community-tag">Official Gaming Community</span>
      <span className="cm-community-line" aria-hidden="true" />
    </div>
  )
}

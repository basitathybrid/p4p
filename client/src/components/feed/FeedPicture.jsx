import communityPicture from '../../assets/community-feed.svg'
import commentPicture from '../../assets/chat-with-us.svg'
import likePicture from '../../assets/feed-like.svg'
import likedPicture from '../../assets/feed-liked.svg'
import photoPicture from '../../assets/feed-photo.svg'

const PICTURES = { community: communityPicture, comment: commentPicture, like: likePicture, liked: likedPicture, photo: photoPicture }

// The feed's icons: the same cream and gold pictures as the home page's tiles and headings.
export function FeedPicture({ name, className = '' }) {
  return <span className={`stat-picture feed-picture ${className}`} aria-hidden="true"><img src={PICTURES[name]} alt="" /></span>
}

// A feed page's title. `back` is the page before it, when that is not the home page.
export function FeedPageHead({ title, back }) {
  return (
    <div className="feed-page-head">
      {back}
      <FeedPicture name="community" className="is-title" />
      <h1>{title}</h1>
    </div>
  )
}

export function FeedEmpty({ children }) {
  return <div className="feed-empty with-icon"><FeedPicture name="community" className="is-title" /><p>{children}</p></div>
}

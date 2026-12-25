import communityPicture from '../../assets/gold/community.webp'
import commentPicture from '../../assets/gold/chat.webp'
import likePicture from '../../assets/gold/like.webp'
import likedPicture from '../../assets/gold/liked.webp'
import photoPicture from '../../assets/gold/photo.webp'

const PICTURES = { community: communityPicture, comment: commentPicture, like: likePicture, liked: likedPicture, photo: photoPicture }

// The feed's icons: the same gold and purple pictures as the home page's tiles and headings.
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

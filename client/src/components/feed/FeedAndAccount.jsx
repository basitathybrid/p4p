import { Link } from 'react-router-dom'
import dragon from '../../assets/dragon/coins.jpg'
import { timeAgo } from '../../feedApi'
import { isOn, isPathOn, useRoomFeatures } from '../../roomFeatures'
import { Icon } from '../ui/Icon'
import { AuthorName, FeedAvatar, Flame, sendMark, withMark } from './Feed'
import { Crowd, FeedHomeSection, Light, useTurningPosts, words } from './FeedBanner'
import './FeedAndAccount.css'

const ROLE = 'customer'
const ACCOUNT = '/customer/request-account'

// One card on the players' Home (Damian, 2027-01-01): the Community Feed above, "Ready to play?" below.
// The posts go by themselves, without dots. A room with only one of the two gets only that part.
export function FeedAndAccount() {
  const { features } = useRoomFeatures(ROLE)
  const feed = isOn(features, 'community_feed')
  const account = isPathOn(features, ACCOUNT)
  if (!account) return feed ? <FeedHomeSection /> : null
  return (
    <div className="fa-home">
      {feed ? <Both /> : <section className="fa is-alone"><Frame /><Account /></section>}
    </div>
  )
}

const Frame = () => <span className="fa-frame" aria-hidden="true"><Light at="low" /><Light at="high" /><Light at="right" /></span>

function Both() {
  const { posts, setPosts, post, turn, box, hold } = useTurningPosts(ROLE)

  const put = (next) => setPosts((list) => list.map((item) => (item.id === next.id ? next : item)))
  async function mark(kind) {
    put(withMark(post, kind))
    try {
      put({ ...post, ...(await sendMark(ROLE, post, kind)) })
    } catch {
      put(post)
    }
  }

  return (
    <section className="fa" ref={box} aria-label="Community Feed and game account">
      <Frame />
      <div className="fa-feed" {...hold}>
        <Link to="/customer/feed" className="fa-name" aria-label="Open the Community Feed"><Crowd /><span>Community<br />Feed</span></Link>
        {post && (
          <Link key={`${post.id}-${turn}`} to={`/customer/feed/${post.id}`} className="fa-post">
            <FeedAvatar role={ROLE} author={post.author} size="sm" />
            <span className="fa-author"><AuthorName author={post.author} /></span>
            <small>{timeAgo(post.secondsAgo)}</small>
            <span className="fa-text">{words(post)}</span>
          </Link>
        )}
        {posts && !post && <Link to="/customer/feed" className="fa-post"><span className="fa-text is-empty">No posts yet. Be the first to share something!</span></Link>}
        {post && (
          <span className="fa-marks">
            <Link to={`/customer/feed/${post.id}`} aria-label={`Comments (${post.commentCount})`}>
              <svg viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M7 2h14a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5h-8l-5 4.300V18H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z" /><path strokeWidth="2.800" strokeLinecap="round" d="M9 10h.01M14 10h.01M19 10h.01" /></svg>
            </Link>
            <button type="button" className={post.likedByMe ? 'is-on' : ''} aria-label="Like" aria-pressed={Boolean(post.likedByMe)} onClick={() => mark('like')}><Icon name={post.likedByMe ? 'heart-filled' : 'heart'} /></button>
            <button type="button" className={post.firedByMe ? 'is-on' : ''} aria-label="Fire" aria-pressed={Boolean(post.firedByMe)} onClick={() => mark('fire')}><Flame /></button>
          </span>
        )}
      </div>
      <span className="fa-line" aria-hidden="true"><i /></span>
      <Account />
    </section>
  )
}

function Account() {
  return (
    <Link to={ACCOUNT} className="fa-account">
      <img src={dragon} alt="" width="720" height="648" className="fa-dragon" />
      <span className="fa-title">Ready to <b>play?</b></span>
      <span className="fa-copy">Request an account to play,<br />earn points, and unlock rewards.</span>
      <span className="fa-go">Request account <Icon name="chevron" /></span>
    </Link>
  )
}

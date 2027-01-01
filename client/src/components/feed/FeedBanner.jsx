import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { feedRequest, timeAgo } from '../../feedApi'
import { useRefreshes } from '../../live'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { useStaffRemembered } from '../../staffMemory'
import { staffPath } from '../../staffRole'
import { useRemembered } from '../../useRemembered'
import { AuthorName, FeedAvatar } from './Feed'
import './FeedBanner.css'

const EACH_MS = 6000
const POSTS = 10

// A supervisor's answers are kept apart from a player's.
export function useRememberedFor(role, key, initial) {
  const player = useRemembered(key, initial)
  const staff = useStaffRemembered(role, key, initial)
  return role === 'customer' ? player : staff
}

// Three players, the middle one under a crown; drawn in lines, so it is sharp at every size.
export const Crowd = () => (
  <svg className="fb-crowd" viewBox="302 84 522 396" fill="none" strokeWidth="19" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <g stroke="#fbd34c">
      <circle cx="409" cy="300" r="46" /><path d="M440 442H327c0-52 30-88 82-88 20 0 36 4 48 10" />
      <circle cx="717" cy="300" r="46" /><path d="M686 442H799c0-52-30-88-82-88-20 0-36 4-48 10" />
      <path d="M441 462c0-74 48-118 122-118s122 44 122 118Z" />
      <path fill="#b4560f" fillOpacity=".75" d="M482 222 456 172c-5-14 4-24 18-22 16-2 26 6 24 18l12 24c12-8 24-11 35-13v-28c-12-12-10-44 18-46 28 2 30 34 18 46v28c11 2 23 5 35 13l12-24c-2-12 8-20 24-18 14-2 23 8 18 22l-26 50" />
      <circle cx="563" cy="268" r="74" fill="#160436" />
    </g>
  </svg>
)

// The purple light that runs into a corner; the same one turned round for the corner across.
export const Light = ({ at }) => (
  <svg className={`fb-light is-${at}`} viewBox="0 0 60 30" aria-hidden="true">
    <defs>
      <linearGradient id={`fb-l1-${at}`}><stop stopColor="#5a18d8" stopOpacity="0" /><stop offset=".16" stopColor="#8b35ff" stopOpacity=".75" /><stop offset=".34" stopColor="#f3b4ff" /><stop offset=".6" stopColor="#a33cff" stopOpacity=".45" /><stop offset="1" stopColor="#7a22ff" stopOpacity="0" /></linearGradient>
      <filter id={`fb-b1-${at}`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="1.3" /></filter>
      <filter id={`fb-b2-${at}`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation=".28" /></filter>
    </defs>
    <path d="M0 18C7 24 14 28 26 29.2L56 30H0Z" fill={`url(#fb-l1-${at})`} filter={`url(#fb-b1-${at})`} />
    <path d="M0 16C7 23 15 27.6 28 29.4L40 30H8Z" fill={`url(#fb-l1-${at})`} filter={`url(#fb-b1-${at})`} opacity=".55" />
    <g fill={`url(#fb-l1-${at})`} filter={`url(#fb-b2-${at})`}>
      <path d="M1 18.5C7 24.4 14 28 26 29.7 13 29.6 5.5 26 1 18.5Z" /><path d="M0 23.4C7 27 15 29 27 29.9 13 30 5.5 28.2 0 23.4Z" />
      <path d="M12 27.6C22 29.4 36 29.6 52 29.7L20 30Z" />
    </g>
  </svg>
)

export const words = (post) => String(post.body || '').replace(/\s+/g, ' ').trim()
  || (post.images?.length > 1 ? `Shared ${post.images.length} pictures` : 'Shared a picture')

// The last posts, and which of them is shown now. It waits under the mouse, and for the keyboard.
export function useTurningPosts(role) {
  const [posts, setPosts] = useRememberedFor(role, 'feedBanner', null)
  const [turn, setTurn] = useState(0)
  const [held, setHeld] = useState(false)
  const refreshes = useRefreshes()
  const box = useRef(null)

  useEffect(() => {
    let alive = true
    feedRequest(role, '/posts').then((data) => { if (alive) setPosts(data.posts.slice(0, POSTS)) }).catch(() => {})
    return () => { alive = false }
  }, [role, refreshes, setPosts])

  const count = posts?.length || 0
  useEffect(() => {
    if (count < 2 || held) return undefined
    // Stands still in the background and where nobody sees it.
    const timer = setInterval(() => {
      const place = box.current?.getBoundingClientRect()
      if (!document.hidden && place && place.bottom > 0 && place.top < window.innerHeight) setTurn((now) => now + 1)
    }, EACH_MS)
    return () => clearInterval(timer)
  }, [count, held])

  const hold = {
    onPointerEnter: (event) => { if (event.pointerType === 'mouse') setHeld(true) },
    onPointerLeave: () => setHeld(false),
    onFocus: (event) => { if (event.target.matches(':focus-visible')) setHeld(true) },
    onBlur: () => setHeld(false),
  }
  return { posts, setPosts, post: count ? posts[turn % count] : null, turn, box, hold }
}

// On Home for staff, and for players without the Request Account part (FeedAndAccount.jsx), from Damian's
// picture of 2027-01-01: the last 10 posts, one after the other. A tap
// opens the post. Nothing at all while the room has the Community Feed switched off.
export function FeedHomeSection({ role = 'customer' }) {
  const { features } = useRoomFeatures(role)
  return isOn(features, 'community_feed') ? <FeedBanner role={role} /> : null
}

function FeedBanner({ role }) {
  const isStaff = role === 'supervisor'
  const { posts, post, turn, box, hold } = useTurningPosts(role)
  const [waiting, setWaiting] = useRememberedFor(role, 'feedWaiting', 0)
  const refreshes = useRefreshes()
  const feed = isStaff ? staffPath('/supervisor/community') : '/customer/feed'

  useEffect(() => {
    let alive = true
    if (isStaff) feedRequest(role, '/manage/summary').then((data) => { if (alive) setWaiting(data.pendingPosts + data.openReports) }).catch(() => {})
    return () => { alive = false }
  }, [role, isStaff, refreshes, setWaiting])

  if (!posts) return null
  return (
    <section className="fb-home" aria-label="Community Feed" ref={box}>
      <div
        className="fb" {...hold}
      >
        <span className="fb-frame" aria-hidden="true"><Light at="low" /><Light at="high" /></span>
        <Link to={feed} className="fb-name" aria-label="Open the Community Feed"><Crowd /><span>Community <b>Feed</b></span></Link>
        {post ? (
          <Link key={`${post.id}-${turn}`} to={`${feed}/${post.id}`} className="fb-post">
            <span className="fb-who">
              <FeedAvatar role={role} author={post.author} size="sm" />
              <span><span className="fb-author"><AuthorName author={post.author} /></span><small>{timeAgo(post.secondsAgo)}</small></span>
            </span>
            <span className="fb-text">{words(post)}</span>
          </Link>
        ) : <Link to={feed} className="fb-post"><span className="fb-text">No posts yet. Be the first to share something!</span></Link>}
      </div>
      {isStaff && waiting > 0 && (
        <Link to={staffPath('/supervisor/community?tab=approvals')} className="feed-waiting">
          <span className="feed-waiting-count">{waiting}</span>
          <span className="feed-waiting-copy"><b>Waiting for you</b><small>Member posts and reports to review</small></span>
          <span className="feed-waiting-go">Review →</span>
        </Link>
      )}
    </section>
  )
}

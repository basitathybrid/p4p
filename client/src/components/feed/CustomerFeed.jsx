import { staffPath } from '../../staffRole'
import { recallCustomerData, rememberCustomerData } from '../../customerCache'
import { GlobalLoader } from '../ui/GlobalLoader'
import { useRemembered } from '../../useRemembered'
import { useStaffRemembered } from '../../staffMemory'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AppLayout } from '../layout/AppLayout'
import { Icon } from '../ui/Icon'
import communityFeedPicture from '../../assets/gold/community.png'
import { feedRequest } from '../../feedApi'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { FeedEmpty, FeedPageHead, FeedPicture } from './FeedPicture'
import { CommentComposer, FeedAvatar, FeedComment, FeedGallery, FeedPost, LoadMore, PostComposer } from './Feed'
import { isOn, useRoomFeatures } from '../../roomFeatures'
import { useRefreshes } from '../../live'

const ROLE = 'customer'

function ShareBar({ role = ROLE, author, to = '/customer/feed/new' }) {
  return (
    <Link to={to} className="feed-share">
      <FeedAvatar role={role} author={author && { ...author, isStaff: false }} size="sm" />
      <span>Share something with the community…</span>
      <FeedPicture name="photo" />
    </Link>
  )
}

function BackToFeed({ to = '/customer/feed' }) {
  return <Link to={to} className="feed-back" aria-label="Back to the feed"><Icon name="chevron-left" /></Link>
}

// Goes up each time someone changes their own profile photo, so the feed on screen shows it too.
function usePhotoChanges() {
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    const changed = () => setChanges((count) => count + 1)
    window.addEventListener('p4p:profile-picture-updated', changed)
    return () => window.removeEventListener('p4p:profile-picture-updated', changed)
  }, [])
  return changes
}

// A supervisor's answers are kept apart from a player's.
function useRememberedFor(role, key, initial = null) {
  const player = useRemembered(key, initial)
  const staff = useStaffRemembered(role, key, initial)
  return role === ROLE ? player : staff
}

function useViewer(role = ROLE) {
  const [viewer, setViewer] = useRememberedFor(role, 'feedViewer')
  const photoChanges = usePhotoChanges()
  useEffect(() => {
    feedRequest(role, '/my-posts').then((data) => setViewer(data.viewer)).catch(() => {})
  }, [role, photoChanges, setViewer])
  return viewer
}

// Home page box: the newest post with its latest comments, plus links to the feed.
// Members see it on their home; supervisors see it on theirs, linking to the Community Feed page.
// Nothing at all while the platform owner has the Community Feed switched off for this room.
export function FeedHomeSection({ role = ROLE }) {
  const { features } = useRoomFeatures(role)
  return isOn(features, 'community_feed') ? <FeedHomeSectionContent role={role} /> : null
}

function FeedHomeSectionContent({ role }) {
  const [state, setState] = useRememberedFor(role, 'feedHome', { loading: true, posts: [], newCount: 0, hasMore: false, error: '' })
  const [waiting, setWaiting] = useRememberedFor(role, 'feedWaiting', 0)
  const viewer = useViewer(role)
  const photoChanges = usePhotoChanges()
  const refreshes = useRefreshes()
  const isStaff = role === 'supervisor'
  const feedLink = isStaff ? staffPath('/supervisor/community') : '/customer/feed'

  useEffect(() => {
    if (!isStaff) return
    feedRequest(role, '/manage/summary').then((data) => setWaiting(data.pendingPosts + data.openReports)).catch(() => {})
  }, [isStaff, role, setWaiting])

  useEffect(() => {
    let alive = true
    feedRequest(role, '/posts')
      .then((data) => { if (alive) setState({ loading: false, posts: data.posts, newCount: data.newCount, hasMore: data.hasMore, error: '' }) })
      .catch((error) => { if (alive) setState((previous) => (previous.loading ? { ...previous, loading: false, error: error.message } : previous)) })
    return () => { alive = false }
  }, [role, photoChanges, setState, refreshes])

  if (state.error) return null
  const [latest, ...rest] = state.posts
  const older = rest.length + (state.hasMore ? 1 : 0)
  return (
    <section className="feed-home" aria-labelledby="feed-home-title">
      <div className="feed-home-head">
        <h2 id="feed-home-title" className="has-heading-picture"><span className="stat-picture heading-picture"><img src={communityFeedPicture} alt="" /></span> Community feed</h2>
        {state.newCount > 0 && <span className="feed-new">{state.newCount}<span className="feed-new-word"> new</span></span>}
        <Link to={feedLink}>See all posts <Icon name="arrowRight" /></Link>
      </div>
      {isStaff && waiting > 0 && (
        <Link to={staffPath('/supervisor/community?tab=approvals')} className="feed-waiting">
          <span className="feed-waiting-count">{waiting}</span>
          <span className="feed-waiting-copy"><b>Waiting for you</b><small>Member posts and reports to review</small></span>
          <span className="feed-waiting-go">Review →</span>
        </Link>
      )}
      <ShareBar role={role} author={viewer} to={isStaff ? staffPath('/supervisor/community') : undefined} />
      {state.loading && <GlobalLoader message="Loading posts..." />}
      {!state.loading && !latest && <div className="feed-empty">No posts yet. Be the first to share something!</div>}
      {latest && (
        <FeedPost
          role={role}
          post={latest}
          isNew={state.newCount > 0}
          inlineComments
          commentsLink={`${feedLink}/${latest.id}`}
          onDeleted={() => setState((previous) => ({ ...previous, posts: previous.posts.slice(1) }))}
        />
      )}
      {older > 0 && (
        <Link to={feedLink} className="feed-older">
          {state.hasMore ? 'Older posts' : `${rest.length} older post${rest.length === 1 ? '' : 's'}`} · See all posts
        </Link>
      )}
    </section>
  )
}

function CustomerFeed() {
  // Starts with the first posts of the last visit, while the newest load.
  const [remembered] = useState(() => recallCustomerData('feed'))
  const [posts, setPosts] = useState(remembered?.posts || [])
  const [state, setState] = useState({ loading: !remembered, busy: false, hasMore: false, nextOffset: 0, newCount: 0, error: '' })
  const [waiting, setWaiting] = useState(0)
  const viewer = useViewer()

  const load = useCallback(async (offset) => {
    setState((previous) => ({ ...previous, busy: true }))
    try {
      const data = await feedRequest(ROLE, `/posts?offset=${offset}`)
      if (!offset) rememberCustomerData('feed', { posts: data.posts })
      setPosts((previous) => (offset ? [...previous, ...data.posts.filter((post) => !previous.some((item) => item.id === post.id))] : data.posts))
      setState((previous) => ({
        ...previous, loading: false, busy: false, hasMore: data.hasMore, nextOffset: data.nextOffset,
        newCount: offset ? previous.newCount : data.newCount, error: '',
      }))
      if (!offset) feedRequest(ROLE, '/seen', { method: 'POST' }).catch(() => {})
    } catch (error) {
      setState((previous) => ({ ...previous, loading: false, busy: false, error: error.message }))
    }
  }, [])

  useEffect(() => { load(0) }, [load])
  // Changed meanwhile: only for a player at the top, so nobody loses their place in the list.
  const refreshes = useRefreshes()
  useEffect(() => { if (refreshes && window.scrollY < 300) load(0) }, [refreshes, load])
  useEffect(() => {
    feedRequest(ROLE, '/my-posts').then((data) => setWaiting(data.posts.filter((post) => post.status === 'pending').length)).catch(() => {})
  }, [])

  const more = useCallback(() => { if (!state.busy && state.hasMore) load(state.nextOffset) }, [load, state.busy, state.hasMore, state.nextOffset])

  return (
    <div className="feed-page">
      <FeedPageHead title="Community Feed" />
      <ShareBar author={viewer} />
      {waiting > 0 && (
        <Link to="/customer/feed/new" className="feed-waiting">
          <span className="feed-waiting-count">{waiting}</span>
          <span className="feed-waiting-copy"><b>Your post{waiting === 1 ? ' is' : 's are'} waiting for approval</b><small>Only you can see {waiting === 1 ? 'it' : 'them'} until a supervisor approves.</small></span>
          <span className="feed-waiting-go">View →</span>
        </Link>
      )}
      {state.loading && <GlobalLoader message="Loading posts..." />}
      {state.error && <p className="feed-error" role="alert">{state.error}</p>}
      {!state.loading && !state.error && !posts.length && <FeedEmpty>No posts yet. Be the first to share something!</FeedEmpty>}
      {posts.map((post, index) => (
        <FeedPost
          key={post.id}
          role={ROLE}
          post={post}
          isNew={index < state.newCount}
          commentsLink={`/customer/feed/${post.id}`}
          onDeleted={(gone) => setPosts((list) => list.filter((item) => item.id !== gone.id))}
        />
      ))}
      <LoadMore onMore={more} busy={state.busy} hasMore={state.hasMore} />
    </div>
  )
}

// One post with all its comments. Supervisors get the same page, with Remove on every comment.
function FeedPostComments({ role = ROLE }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const feed = role === ROLE ? '/customer/feed' : staffPath('/supervisor/community')
  const [post, setPost] = useState(null)
  const [comments, setComments] = useState([])
  const [paging, setPaging] = useState({ hasMore: false, busy: false })
  const [error, setError] = useState('')

  const loadComments = useCallback(async (offset) => {
    setPaging((previous) => ({ ...previous, busy: true }))
    try {
      const data = await feedRequest(role, `/posts/${id}/comments?offset=${offset}`)
      setComments((previous) => (offset ? [...previous, ...data.comments.filter((comment) => !previous.some((item) => item.id === comment.id))] : data.comments))
      setPaging({ hasMore: data.hasMore, busy: false })
    } catch (failure) {
      setPaging((previous) => ({ ...previous, busy: false }))
      setError(failure.message)
    }
  }, [id, role])

  useEffect(() => {
    setPost(null)
    setError('')
    feedRequest(role, `/posts/${id}`).then((data) => setPost(data.post)).catch((failure) => setError(failure.message))
    loadComments(0)
    feedRequest(role, '/seen', { method: 'POST' }).catch(() => {})
  }, [id, role, loadComments])

  // The newest comment is on top, so a supervisor writes there; a player's box stays at the bottom of the screen.
  const composer = post && (
    <CommentComposer
      role={role}
      postId={post.id}
      onAdded={(comment, reward) => {
        setComments((list) => [comment, ...list])
        setPost((previous) => ({ ...previous, reward: reward || previous.reward, commentCount: previous.commentCount + 1 }))
      }}
    />
  )

  return (
    <div className="feed-page">
      <FeedPageHead title="Comments" back={<BackToFeed to={feed} />} />
      {error && <div className="feed-empty">{error}</div>}
      {post && (
        <FeedPost
          role={role}
          post={{ ...post, commentCount: Math.max(post.commentCount, comments.length) }}
          onChange={setPost}
          onDeleted={() => { if (role !== ROLE) notifyAuditLogUpdated(); navigate(feed) }}
        />
      )}
      {post && post.status === 'approved' && (
        <>
          {role !== ROLE && <div className="feed-comments-panel">{composer}</div>}
          <div className="feed-comments-panel" aria-label="Comments">
            {!comments.length && !paging.busy && <p className="feed-muted">No comments yet. Say something nice!</p>}
            {comments.map((comment) => (
              <FeedComment
                key={comment.id}
                role={role}
                comment={comment}
                onDeleted={(gone) => {
                  if (role !== ROLE) notifyAuditLogUpdated()
                  setComments((list) => list.filter((item) => item.id !== gone.id))
                  setPost((previous) => ({ ...previous, commentCount: Math.max(0, previous.commentCount - 1) }))
                }}
              />
            ))}
            {paging.hasMore && (
              <button type="button" className="feed-link-button" disabled={paging.busy} onClick={() => loadComments(comments.length)}>
                {paging.busy ? 'Loading…' : 'Show older comments'}
              </button>
            )}
          </div>
          {role === ROLE && <div className="feed-sticky-composer">{composer}</div>}
        </>
      )}
    </div>
  )
}

function MyPost({ post, onDeleted }) {
  const [error, setError] = useState('')
  const declined = post.status === 'declined'
  async function remove() {
    try {
      await feedRequest(ROLE, `/posts/${post.id}`, { method: 'DELETE' })
      onDeleted(post)
    } catch (failure) {
      setError(failure.message)
    }
  }
  return (
    <article className={`feed-post feed-mine${declined ? ' is-declined' : ''}`}>
      <div className="feed-mine-label">
        <Icon name={declined ? 'x' : 'pending'} />
        <span>{declined ? 'Not approved' : 'Waiting for approval'}</span>
        <span>Only you can see this</span>
      </div>
      {declined && <p className="feed-mine-reason" style={{ paddingTop: 12 }}>Reason: {post.declineReason}</p>}
      {post.body && <p className="feed-post-text" style={{ paddingTop: declined ? 0 : 12 }}>{post.body}</p>}
      <FeedGallery role={ROLE} images={post.images} />
      <div className="feed-post-actions">
        <button type="button" className="is-danger" onClick={remove}><Icon name="trash" /> {declined ? 'Remove' : 'Delete post'}</button>
      </div>
      {error && <p className="feed-error" role="alert" style={{ padding: '0 12px 12px' }}>{error}</p>}
    </article>
  )
}

function CustomerNewPost() {
  const [mine, setMine] = useState({ loading: true, posts: [], viewer: null, maxPending: 5 })
  const [sent, setSent] = useState(false)

  const loadMine = useCallback(() => {
    feedRequest(ROLE, '/my-posts')
      .then((data) => setMine({ loading: false, posts: data.posts, viewer: data.viewer, maxPending: data.maxPending }))
      .catch(() => setMine((previous) => ({ ...previous, loading: false })))
  }, [])
  useEffect(() => { loadMine() }, [loadMine])

  const pending = mine.posts.filter((post) => post.status === 'pending').length
  const full = pending >= mine.maxPending

  return (
    <div className="feed-page">
      <FeedPageHead title="New post" back={<BackToFeed />} />
      {sent && <p className="feed-status" role="status">Sent! A supervisor will check your post. You'll get a notification when it's live.</p>}
      {full
        ? <div className="feed-empty">You have {mine.maxPending} posts waiting for approval. You can share more once a supervisor has checked them.</div>
        : (
          <PostComposer
            role={ROLE}
            author={mine.viewer}
            submitLabel="Send for approval"
            note="A supervisor checks member posts before everyone can see them. You'll get a notification when yours is approved."
            onPosted={() => { setSent(true); loadMine() }}
          />
        )}
      {mine.posts.length > 0 && <h2 className="feed-section-title">Your posts</h2>}
      {mine.posts.map((post) => (
        <MyPost key={post.id} post={post} onDeleted={(gone) => setMine((previous) => ({ ...previous, posts: previous.posts.filter((item) => item.id !== gone.id) }))} />
      ))}
    </div>
  )
}

export function CustomerFeedPage() {
  return <AppLayout route="customer"><CustomerFeed /></AppLayout>
}

export function CustomerFeedPostPage() {
  return <AppLayout route="customer"><FeedPostComments /></AppLayout>
}

export function SupervisorFeedPostPage() {
  return <AppLayout route="supervisor"><FeedPostComments role="supervisor" /></AppLayout>
}

export function CustomerNewPostPage() {
  return <AppLayout route="customer"><CustomerNewPost /></AppLayout>
}

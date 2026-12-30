import { staffPath } from '../../staffRole'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppLayout } from '../layout/AppLayout'
import { notifyAuditLogUpdated } from '../../auditEvents'
import { feedRequest, timeAgo } from '../../feedApi'
import { FeedEmpty, FeedPicture } from './FeedPicture'
import { AuthorName, FeedAvatar, FeedComment, FeedGallery, FeedPost, LoadMore, PostComposer } from './Feed'

// Damian and the supervisors: write posts, keep an eye on comments, and approve or decline
// member posts and reports. Any supervisor can make these decisions; each one is logged.

const ROLE = 'supervisor'
const DECLINE_REASONS = ['Links or adverts', 'Not about the group', 'Inappropriate', 'Other']

function useSummary() {
  const [summary, setSummary] = useState({ pendingPosts: 0, openReports: 0 })
  const refresh = useCallback(() => {
    feedRequest(ROLE, '/manage/summary').then(setSummary).catch(() => {})
  }, [])
  useEffect(() => { refresh() }, [refresh])
  return [summary, refresh]
}

function FeedTab({ summary, openApprovals }) {
  const [posts, setPosts] = useState([])
  const [paging, setPaging] = useState({ loading: true, busy: false, hasMore: false, nextOffset: 0, error: '' })
  const [comments, setComments] = useState([])
  const [posted, setPosted] = useState('')

  const load = useCallback(async (offset) => {
    setPaging((previous) => ({ ...previous, busy: true }))
    try {
      const data = await feedRequest(ROLE, `/posts?offset=${offset}`)
      setPosts((previous) => (offset ? [...previous, ...data.posts.filter((post) => !previous.some((item) => item.id === post.id))] : data.posts))
      setPaging({ loading: false, busy: false, hasMore: data.hasMore, nextOffset: data.nextOffset, error: '' })
      if (!offset) feedRequest(ROLE, '/seen', { method: 'POST' }).catch(() => {})
    } catch (error) {
      setPaging((previous) => ({ ...previous, loading: false, busy: false, error: error.message }))
    }
  }, [])

  const loadComments = useCallback(() => {
    feedRequest(ROLE, '/manage/comments').then((data) => setComments(data.comments)).catch(() => {})
  }, [])

  useEffect(() => { load(0); loadComments() }, [load, loadComments])
  const more = useCallback(() => { if (!paging.busy && paging.hasMore) load(paging.nextOffset) }, [load, paging.busy, paging.hasMore, paging.nextOffset])
  const waiting = summary.pendingPosts + summary.openReports

  return (
    <>
      {waiting > 0 && (
        <button type="button" className="feed-waiting" onClick={openApprovals}>
          <span className="feed-waiting-count">{waiting}</span>
          <span className="feed-waiting-copy">
            <b>Waiting for you</b>
            <small>
              {summary.pendingPosts} member post{summary.pendingPosts === 1 ? '' : 's'} to approve · {summary.openReports} report{summary.openReports === 1 ? '' : 's'}
            </small>
          </span>
          <span className="feed-waiting-go">Review →</span>
        </button>
      )}

      <h2 className="feed-section-title">New post</h2>
      {posted && <p className="feed-status" role="status">{posted}</p>}
      <PostComposer
        role={ROLE}
        submitLabel="Post to all members"
        note="Your post goes live straight away and every member gets a bell notification."
        onPosted={(post) => {
          setPosts((list) => [{ ...post, latestComments: [] }, ...list])
          setPosted('Posted. Every member has been notified.')
          notifyAuditLogUpdated()
        }}
      />

      <h2 className="feed-section-title">Posts</h2>
      {paging.loading && <div className="feed-empty">Loading posts…</div>}
      {paging.error && <p className="feed-error" role="alert">{paging.error}</p>}
      {!paging.loading && !posts.length && <FeedEmpty>No posts yet.</FeedEmpty>}
      {posts.map((post) => (
        <FeedPost
          key={post.id}
          role={ROLE}
          post={post}
          inlineComments
          commentsLink={staffPath(`/supervisor/community/${post.id}`)}
          onDeleted={(gone) => { setPosts((list) => list.filter((item) => item.id !== gone.id)); notifyAuditLogUpdated() }}
        />
      ))}
      <LoadMore onMore={more} busy={paging.busy} hasMore={paging.hasMore} />

      <h2 className="feed-section-title">Latest comments</h2>
      <div className="feed-comments-panel">
        {!comments.length && <p className="feed-muted">No comments yet.</p>}
        {comments.map((comment) => (
          <FeedComment
            key={comment.id}
            role={ROLE}
            comment={comment}
            showPost
            onDeleted={(gone) => { setComments((list) => list.filter((item) => item.id !== gone.id)); notifyAuditLogUpdated() }}
          />
        ))}
      </div>
    </>
  )
}

function PendingPost({ post, onDone }) {
  const [declining, setDeclining] = useState(false)
  const [choice, setChoice] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const firstName = post.author.name.split(' ')[0]

  async function decide(approve) {
    setBusy(true)
    setError('')
    try {
      const reason = [choice !== 'Other' ? choice : '', message.trim()].filter(Boolean).join(': ')
      await feedRequest(ROLE, `/manage/posts/${post.id}/${approve ? 'approve' : 'decline'}`, approve ? { method: 'POST' } : { method: 'POST', body: { reason } })
      notifyAuditLogUpdated()
      onDone(post, approve ? 'approved' : 'declined')
    } catch (failure) {
      setError(failure.message)
      if (failure.status === 409) onDone(post, 'gone')
    } finally {
      setBusy(false)
    }
  }

  const reasonReady = (choice && choice !== 'Other') || message.trim()
  return (
    <article className="feed-post" style={declining ? { borderColor: '#a33a4a' } : undefined}>
      <header className="feed-post-head">
        <FeedAvatar role={ROLE} author={post.author} />
        <div className="feed-post-who">
          <div className="feed-author"><AuthorName author={post.author} /></div>
          <span className="feed-muted">
            {timeAgo(post.secondsAgo)} · {post.images.length ? `${post.images.length} picture${post.images.length === 1 ? '' : 's'}` : 'text only'}
          </span>
        </div>
      </header>
      {post.body && <p className="feed-post-text">{post.body}</p>}
      <FeedGallery role={ROLE} images={post.images} />
      <div style={{ height: 12 }} />
      {!declining ? (
        <div className="feed-review-actions">
          <button type="button" className="feed-button feed-button-green" disabled={busy} onClick={() => decide(true)}>Approve</button>
          <button type="button" className="feed-button feed-button-danger" disabled={busy} onClick={() => setDeclining(true)}>Decline</button>
        </div>
      ) : (
        <div className="feed-decline">
          <p className="feed-decline-title">Why are you declining it? {firstName} will see this.</p>
          <div className="feed-chips">
            {DECLINE_REASONS.map((reason) => (
              <button key={reason} type="button" aria-pressed={choice === reason} onClick={() => setChoice(reason)}>{reason}</button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`decline-${post.id}`}>Message to {firstName}</label>
          <input
            id={`decline-${post.id}`}
            value={message}
            maxLength={250}
            placeholder={choice === 'Other' ? `Tell ${firstName} why` : 'Add a short message (optional)'}
            onChange={(event) => setMessage(event.target.value)}
          />
          <div className="feed-row">
            <button type="button" className="feed-button" disabled={busy} onClick={() => { setDeclining(false); setChoice(''); setMessage('') }}>Cancel</button>
            <button type="button" className="feed-button feed-button-danger" disabled={busy || !reasonReady} onClick={() => decide(false)}>Decline post</button>
          </div>
        </div>
      )}
      {error && <p className="feed-error" role="alert" style={{ padding: '0 12px 12px' }}>{error}</p>}
    </article>
  )
}

function ReportItem({ item, onDone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function resolve(action) {
    setBusy(true)
    try {
      await feedRequest(ROLE, '/manage/reports/resolve', { method: 'POST', body: { targetType: item.targetType, targetId: item.targetId, action } })
      notifyAuditLogUpdated()
      onDone(item)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  const label = `${item.targetType === 'post' ? 'Post' : 'Comment'} · reported by ${item.reports} member${item.reports === 1 ? '' : 's'}`
  return (
    <article className="feed-post">
      <div className="feed-report-label">{label}</div>
      {item.targetType === 'comment'
        ? <div className="feed-report-comment"><FeedComment role={ROLE} comment={{ ...item.comment, canDelete: false }} showPost /></div>
        : (
          <>
            <header className="feed-post-head">
              <FeedAvatar role={ROLE} author={item.post.author} />
              <div className="feed-post-who"><b>{item.post.author.name}</b><span className="feed-muted">{timeAgo(item.post.secondsAgo)}</span></div>
            </header>
            {item.post.body && <p className="feed-post-text">{item.post.body}</p>}
            <FeedGallery role={ROLE} images={item.post.images} />
            <div style={{ height: 12 }} />
          </>
        )}
      <div className="feed-review-actions">
        <button type="button" className="feed-button feed-button-danger" disabled={busy} onClick={() => resolve('remove')}>Remove {item.targetType}</button>
        <button type="button" className="feed-button" disabled={busy} onClick={() => resolve('keep')}>Keep it</button>
      </div>
      {error && <p className="feed-error" role="alert" style={{ padding: '0 12px 12px' }}>{error}</p>}
    </article>
  )
}

function ApprovalsTab({ refreshSummary }) {
  const [pending, setPending] = useState({ loading: true, posts: [], error: '' })
  const [reports, setReports] = useState([])
  const [status, setStatus] = useState('')

  const load = useCallback(() => {
    feedRequest(ROLE, '/manage/pending')
      .then((data) => setPending({ loading: false, posts: data.posts, error: '' }))
      .catch((error) => setPending({ loading: false, posts: [], error: error.message }))
    feedRequest(ROLE, '/manage/reports').then((data) => setReports(data.reports)).catch(() => {})
  }, [])
  useEffect(() => { load() }, [load])

  return (
    <>
      {status && <p className="feed-status" role="status">{status}</p>}
      <h2 className="feed-section-title">Member posts · {pending.posts.length}</h2>
      {pending.loading && <div className="feed-empty">Loading…</div>}
      {pending.error && <p className="feed-error" role="alert">{pending.error}</p>}
      {!pending.loading && !pending.posts.length && <div className="feed-empty">No member posts waiting. All caught up!</div>}
      {pending.posts.map((post) => (
        <PendingPost
          key={post.id}
          post={post}
          onDone={(done, result) => {
            setPending((previous) => ({ ...previous, posts: previous.posts.filter((item) => item.id !== done.id) }))
            setStatus(result === 'approved' ? `${done.author.name}'s post is live.` : result === 'declined' ? `${done.author.name}'s post was declined. They've been told why.` : 'Another supervisor already handled that post.')
            refreshSummary()
          }}
        />
      ))}

      <h2 className="feed-section-title">Reports · {reports.length}</h2>
      {!reports.length && <div className="feed-empty">No reports. 🎉</div>}
      {reports.map((item) => (
        <ReportItem
          key={`${item.targetType}-${item.targetId}`}
          item={item}
          onDone={(done) => { setReports((list) => list.filter((entry) => entry !== done)); refreshSummary() }}
        />
      ))}
      <p className="feed-note-center">Member posts nobody reviews within 7 days are declined automatically.<br />Every approval, decline and removal is logged with who did it.</p>
    </>
  )
}

function SupervisorCommunity() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'approvals' ? 'approvals' : 'feed'
  const [summary, refreshSummary] = useSummary()
  const waiting = summary.pendingPosts + summary.openReports
  const go = (next) => setParams(next === 'feed' ? {} : { tab: next })

  return (
    <div className="feed-page">
      <div className="feed-tabs" role="tablist" aria-label="Community feed">
        <button type="button" role="tab" aria-selected={tab === 'feed'} onClick={() => go('feed')}>
          Feed
        </button>
        <button type="button" role="tab" aria-selected={tab === 'approvals'} onClick={() => go('approvals')}>
          Approvals{waiting ? ` · ${waiting}` : ''}
        </button>
      </div>
      {tab === 'feed'
        ? <FeedTab summary={summary} openApprovals={() => go('approvals')} />
        : <ApprovalsTab refreshSummary={refreshSummary} />}
    </div>
  )
}

export function SupervisorCommunityPage() {
  return (
    <AppLayout route="supervisor">
      <div className="page-header compact"><h1 className="feed-staff-title"><FeedPicture name="community" className="is-title" /> Community Feed</h1></div>
      <SupervisorCommunity />
    </AppLayout>
  )
}

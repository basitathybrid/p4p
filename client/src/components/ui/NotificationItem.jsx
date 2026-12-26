import { useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

const APPROVAL = { pending_review: 'Pending approval', approved: 'Approved', rejected: 'Rejected', superseded: 'Superseded by a later sign-up', unavailable: 'Application unavailable' }

// One notification in the bell's list: its message on one line, and the whole of it after "See more".
// For players the button that leads somewhere is part of what opens, and the change is animated.
// Staff keep that button in view, so their approvals stay one tap away.
export function NotificationItem({ notification, expanded, staff, onToggle, onRead, onOpen }) {
  const { metadata } = notification
  const rowRef = useRef(null)
  const messageRef = useRef(null)
  const heightRef = useRef(null)
  const [cut, setCut] = useState(false)
  const message = metadata?.approvalStatus && metadata.approvalStatus !== 'pending_review'
    ? 'This sign-up is no longer pending approval.'
    : notification.message
  const action = notification.actionUrl ? metadata?.actionLabel || 'Open' : ''
  const canExpand = expanded || cut || Boolean(action && !staff)

  // Is the one line too short for the message? Asked again when the box changes width.
  useLayoutEffect(() => {
    if (expanded) return undefined
    const line = messageRef.current
    const measure = () => setCut(line.scrollWidth > line.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(line)
    return () => observer.disconnect()
  }, [expanded, message])

  useLayoutEffect(() => {
    const row = rowRef.current
    const from = heightRef.current
    const to = row.offsetHeight
    heightRef.current = to
    if (from === null || from === to) return
    if (expanded) row.scrollIntoView({ block: 'nearest' })
    if (staff || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    row.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 220, easing: 'ease' })
  }, [expanded, staff])

  function handleClick() {
    if (!notification.readAt) onRead(notification)
    if (canExpand) onToggle()
  }

  const more = canExpand && <span className="notification-item-more">{expanded ? 'See less' : 'See more'}</span>

  return (
    <div ref={rowRef} className={`notification-item ${notification.readAt ? 'read' : 'unread'}${expanded ? ' is-expanded' : ''}`}>
      <button type="button" className="notification-item-toggle" aria-expanded={canExpand ? expanded : undefined} onClick={handleClick}>
        <span className="notification-item-title">{notification.title}</span>
        <span className="notification-item-line">
          <span className="notification-item-message" ref={messageRef}>{message}</span>
          {!expanded && more}
        </span>
        {metadata?.approvalStatus && <span className="notification-item-date">{APPROVAL[metadata.approvalStatus]}</span>}
        {expanded && metadata?.effectiveDateLabel && <span className="notification-item-date">Effective {metadata.effectiveDateLabel}</span>}
        <span className="notification-item-line">
          <span className="notification-item-date">{new Date(notification.createdAt).toLocaleString()}</span>
          {expanded && more}
        </span>
      </button>
      {action && (expanded || staff) && (
        <button type="button" className="notification-item-action" onClick={() => onOpen(notification)}>
          {action} <Icon name="arrowRight" />
        </button>
      )}
    </div>
  )
}

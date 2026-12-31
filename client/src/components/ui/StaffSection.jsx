import { useId } from 'react'
import { Icon } from './Icon'
import './StaffSection.css'

// One section of the supervisors' tools, with a heading that opens and closes it. Closed, it says how
// many tools are inside and, in red, how many people wait there.
export function StaffSection({ title, count, waiting = 0, open, onToggle, className, children }) {
  const id = useId()
  return (
    <section className={`staff-section${open ? ' is-open' : ''}`}>
      <h2>
        <button type="button" className="staff-section-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span>{title}</span>
          {!open && <b aria-label={`${count} ${count === 1 ? 'tool' : 'tools'}`}>{count}</b>}
          {!open && waiting > 0 && <b className="is-waiting" aria-label={`${waiting} waiting`}>{waiting > 99 ? '99+' : waiting}</b>}
          <Icon name="chevron-down" />
        </button>
      </h2>
      <div id={id} className={className} hidden={!open}>{open && children}</div>
    </section>
  )
}

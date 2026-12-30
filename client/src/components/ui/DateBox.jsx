import { shortDay } from '../../roomNumbers'
import { Icon } from './Icon'
import './DateBox.css'

// A date box that is never blank. An iPhone shows nothing at all in an empty date box, so on phones and
// tablets our own writing shows, and the phone's date box lies unseen on top: a tap anywhere opens it.
// Computers keep their own date box, because there a date can also be typed.
export function DateBox({ caption, label, value, onChange }) {
  return (
    <div className={`date-box ${value ? 'is-set' : ''}`}>
      <em aria-hidden="true">{caption}</em>
      <b aria-hidden="true">{value ? shortDay(value, true) : 'MM/DD/YYYY'}</b>
      <input type="date" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <Icon name="calendar" />
    </div>
  )
}

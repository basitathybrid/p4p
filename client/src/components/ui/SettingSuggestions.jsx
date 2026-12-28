import { SUGGESTIONS, matchingSuggestion } from '../../settingSuggestions'
import { Icon } from './Icon'
import './SettingSuggestions.css'

// Above a settings form: ready-made numbers to start from.
export function SettingSuggestions({ kind, draft, onChoose }) {
  return (
    <label className="setting-suggestions">
      <span><Icon name="spark" /> Suggested settings</span>
      <select value={matchingSuggestion(kind, draft)} onChange={(event) => onChoose(SUGGESTIONS[kind][Number(event.target.value)].values)}>
        <option value="" disabled>Choose a suggestion</option>
        {SUGGESTIONS[kind].map(({ name, note }, index) => <option key={name} value={index}>{name}: {note}</option>)}
      </select>
      <small>Fills in the form. Nothing changes until you save.</small>
    </label>
  )
}

export default SettingSuggestions

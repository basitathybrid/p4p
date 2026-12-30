import { useState } from 'react'
import { activeFilterCount } from '../../playerFilters'
import { DateBox } from './DateBox'
import { Icon } from './Icon'

export function RangeField({ label, name, type = 'number', from, to, filters, onChange }) {
  const box = (key, caption) => (type === 'date'
    ? <DateBox caption={caption} label={`${name} ${caption.toLowerCase()}`} value={filters[key]} onChange={(value) => onChange(key, value)} />
    : <input aria-label={`${name} ${caption.toLowerCase()}`} type="number" min="0" inputMode="decimal" value={filters[key]} onChange={(event) => onChange(key, event.target.value)} placeholder={caption} />)
  return (
    <div className="field is-range" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="mini-inputs">
        {box(from, 'From')}
        <span aria-hidden="true">–</span>
        {box(to, 'To')}
      </div>
    </div>
  )
}

export function FiltersToggle({ open, active, controls, onToggle }) {
  return (
    <button type="button" className="player-filters-toggle" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      Filters{active > 0 && <span className="player-filters-count" aria-label={`${active} in use`}>{active}</span>}
      <Icon name={open ? 'chevron-up' : 'chevron-down'} />
    </button>
  )
}

// Everything but the search box. The supervisor's list has its own buttons for the status.
export function PlayerFilterFields({ idPrefix, filters, onChange, onClear, open, withStatus = true }) {
  const id = (name) => `${idPrefix}-${name}`
  return (
    <div id={id('more')} className={`player-filters-more ${open ? 'is-open' : ''}`}>
      <div className="field"><label htmlFor={id('tier')}>Tier</label><select id={id('tier')} value={filters.tier} onChange={(event) => onChange('tier', event.target.value)}><option value="">All tiers</option>{['Bronze', 'Silver', 'Gold', 'Diamond'].map((tier) => <option key={tier} value={tier}>{tier}</option>)}</select></div>
      {withStatus && <div className="field"><label htmlFor={id('status')}>Approval Status</label><select id={id('status')} value={filters.status} onChange={(event) => onChange('status', event.target.value)}><option value="">All statuses</option><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></div>}
      <RangeField label="Game room deposits ($)" name="Game room deposits" from="minVolume" to="maxVolume" filters={filters} onChange={onChange} />
      <RangeField label="Number of transactions" name="Number of transactions" from="minCount" to="maxCount" filters={filters} onChange={onChange} />
      <div className="field is-type"><label htmlFor={id('type')}>Transaction Type Used</label><select id={id('type')} value={filters.transactionType} onChange={(event) => onChange('transactionType', event.target.value)}><option value="">Any type</option><option value="buy">Buy</option><option value="send">Send</option><option value="receive">Receive</option><option value="sell">Sell</option></select></div>
      <RangeField label="Last activity date" name="Last activity" type="date" from="lastActivityFrom" to="lastActivityTo" filters={filters} onChange={onChange} />
      <RangeField label="Sign-up date" name="Sign-up date" type="date" from="signupFrom" to="signupTo" filters={filters} onChange={onChange} />
      <button type="button" className="clear-button" onClick={onClear}>Clear Filters</button>
    </div>
  )
}

// Search and filters for the staff's Player Details. On phones and tablets only the search box shows;
// the rest opens with the Filters button.
export function PlayerFilters({ idPrefix, filters, onChange, onClear }) {
  const [open, setOpen] = useState(false)
  const active = activeFilterCount(filters)
  const id = (name) => `${idPrefix}-${name}`

  return (
    <div className="filters-bar player-filters">
      <div className="player-filters-top">
        <div className="field is-search"><label htmlFor={id('search')}>Search by Name or Phone</label><input id={id('search')} value={filters.search} onChange={(event) => onChange('search', event.target.value)} placeholder="Name or phone" /></div>
        <FiltersToggle open={open} active={active} controls={id('more')} onToggle={() => setOpen((current) => !current)} />
      </div>
      <PlayerFilterFields idPrefix={idPrefix} filters={filters} onChange={onChange} onClear={onClear} open={open} />
    </div>
  )
}

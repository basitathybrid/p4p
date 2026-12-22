import { useState } from 'react'
import { activeFilterCount, TRANSACTION_FILTER_FIELDS } from '../../playerFilters'
import { FiltersToggle, RangeField } from './PlayerFilters'

// Search and filters for All Transactions, folded behind a button on phones and tablets.
export function TransactionFilters({ filters, onChange, onClear }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="filters-bar player-filters transaction-filters">
      <div className="player-filters-top">
        <div className="field is-search"><label htmlFor="transaction-search">Search transactions</label><input id="transaction-search" value={filters.search} onChange={(event) => onChange('search', event.target.value)} placeholder="Name, phone or ID" /></div>
        <FiltersToggle open={open} active={activeFilterCount(filters, TRANSACTION_FILTER_FIELDS)} controls="transaction-more" onToggle={() => setOpen((current) => !current)} />
      </div>
      <div id="transaction-more" className={`player-filters-more ${open ? 'is-open' : ''}`}>
        <div className="field"><label htmlFor="transaction-type">Type</label><select id="transaction-type" value={filters.type} onChange={(event) => onChange('type', event.target.value)}><option value="">All types</option><option value="send">Send</option><option value="receive">Receive</option><option value="buy">Buy</option><option value="sell">Sell</option></select></div>
        <div className="field"><label htmlFor="transaction-status">Status</label><select id="transaction-status" value={filters.status} onChange={(event) => onChange('status', event.target.value)}><option value="">All statuses</option><option value="completed">Completed</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="refunded">Refunded</option></select></div>
        <RangeField label="Date" name="Date" type="date" from="dateFrom" to="dateTo" filters={filters} onChange={onChange} />
        <button type="button" className="clear-button" onClick={onClear}>Clear Filters</button>
      </div>
    </div>
  )
}

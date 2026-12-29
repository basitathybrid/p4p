import { useState } from 'react'
import { staffTierRules, tierRules } from '../../tierRules'
import { Icon } from './Icon'
import './TierRules.css'

function RuleList({ rules, numbered }) {
  const List = numbered ? 'ol' : 'ul'
  return (
    <List className="tier-rules-list">
      {rules.map((rule, index) => (
        <li key={rule.title}>
          <span className="tier-rules-mark" aria-hidden="true">{numbered ? index + 1 : <Icon name={rule.icon} />}</span>
          <div><b>{rule.title}</b><p>{rule.text}</p></div>
        </li>
      ))}
    </List>
  )
}

function Example({ lines }) {
  return (
    <div className="tier-rules-example">
      <b>Example</b>
      <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </div>
  )
}

// On the player's Rewards & Tiers page.
export function PlayerTierRules({ days, tiers, rates }) {
  const { rules, example } = tierRules({ days, tiers, rates })
  if (!rules.length) return null
  return <><RuleList rules={rules} numbered /><Example lines={example} /></>
}

const OPEN_KEY = 'p4p_tier_rules_open'

// On the staff's tier pages: the same rules, and what only staff need. It starts open on computers and
// closed on phones and tablets, and stays as they leave it.
export function StaffTierRules({ who, days, tiers, rates }) {
  const [open] = useState(() => {
    const kept = window.localStorage.getItem(OPEN_KEY)
    return kept ? kept === '1' : window.matchMedia('(min-width: 1025px)').matches
  })
  const { rules, example } = tierRules({ days, tiers, rates, staff: true })
  if (!rules.length) return null
  const remember = (event) => {
    if (event.currentTarget.open !== open) window.localStorage.setItem(OPEN_KEY, event.currentTarget.open ? '1' : '0')
  }
  return (
    <details className="tier-rules-card" open={open} onToggle={remember}>
      <summary><Icon name="info" /><b>How tiers work</b><Icon name="chevron-down" /></summary>
      <RuleList rules={rules} numbered />
      <Example lines={example} />
      <h3>For staff</h3>
      <RuleList rules={staffTierRules(who, days)} />
    </details>
  )
}

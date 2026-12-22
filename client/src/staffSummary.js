// The staff home boxes: approved players and how many are in each tier.
const TIERS = [['Bronze', 'bronze'], ['Silver', 'silver'], ['Gold', 'gold'], ['Diamond', 'diamond']]

function percent(part, whole) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%'
}

// Until the numbers have loaded (or when they can't be), show a dash, never a made-up 0.
export function staffStats(summary) {
  const approved = summary?.approved
  return [
    {
      title: 'Total Approved Customers',
      value: summary ? String(approved) : '—',
      percent: summary ? `${percent(approved, summary.signups)} of sign-ups` : '',
      tone: 'blue',
    },
    ...TIERS.map(([title, tone]) => ({
      title,
      value: summary ? String(summary.tiers[title]) : '—',
      percent: summary ? `${percent(summary.tiers[title], approved)} of approved` : '',
      tone,
    })),
  ]
}

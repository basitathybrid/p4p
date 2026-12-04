// Gold icons for the support pre-chat fields (Facebook name, issue, group).
export function SupportFieldIcon({ name }) {
  if (name === 'facebook') {
    return (
      <svg viewBox="0 0 24 24">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="currentColor" />
        <path d="M13.4 20v-6.3h2.2l.4-2.6h-2.6V9.5c0-.8.3-1.3 1.4-1.3H16V5.9a17 17 0 0 0-2-.1c-2.1 0-3.4 1.2-3.4 3.4v1.9H8.4v2.6h2.2V20h2.8Z" fill="#1a0b2b" />
      </svg>
    )
  }
  if (name === 'issue') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5h0a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" />
        <path d="M8 9h8M8 12.2h5.5" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="7.2" r="3" />
      <circle cx="5.6" cy="9" r="2.2" />
      <circle cx="18.4" cy="9" r="2.2" />
      <path d="M6.8 18.5c0-3.1 2.3-5.4 5.2-5.4s5.2 2.3 5.2 5.4Z" />
      <path d="M1.5 18c0-2.4 1.7-4.2 3.9-4.2.8 0 1.4.2 2 .5a7 7 0 0 0-1.6 3.7Z" />
      <path d="M22.5 18c0-2.4-1.7-4.2-3.9-4.2-.8 0-1.4.2-2 .5a7 7 0 0 1 1.6 3.7Z" />
    </svg>
  )
}

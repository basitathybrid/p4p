export function Icon({ name, className = '' }) {
  const common = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.8',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }

  const icons = {
    link: (<svg {...common}><path d="M10 14a4 4 0 0 0 5.7 0l3.3-3.3a4 4 0 0 0-5.7-5.7l-1.4 1.4" /><path d="M14 10a4 4 0 0 0-5.7 0L5 13.3A4 4 0 0 0 10.7 19l1.4-1.4" /></svg>),
    key: (<svg {...common}><circle cx="8" cy="15.5" r="4" /><path d="M11 12.600 19.500 4M16 7.600l2.800 2.800M13.600 10l1.900 1.900" /></svg>),
    power: (<svg {...common}><path d="M12 3.500v8" /><path d="M7.200 6.600a7.500 7.500 0 1 0 9.600 0" /></svg>),
    hash: (<svg {...common}><path d="M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16" /></svg>),
    'user-search': (<svg {...common}><circle cx="9.5" cy="8" r="3.8" /><path d="M3 20c.3-3.900 2.900-6.200 6.500-6.200 1 0 1.900.2 2.700.5" /><circle cx="16.500" cy="16" r="3.300" /><path d="m19 18.500 2.300 2.300" /></svg>),
    smile: (<svg {...common}><circle cx="12" cy="12" r="8.7" /><path d="M8.2 14.2a4.4 4.4 0 0 0 7.6 0M9 9.4v.4M15 9.4v.4" /></svg>),
    moon: (<svg {...common}><path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z" /></svg>),
    clock: (<svg {...common}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.2V12l3.2 2" /></svg>),
    present: (<svg {...common}><rect x="3.5" y="8" width="17" height="4" rx="1" /><path d="M5 12v8h14v-8M12 8v12M12 8C10.5 4 6.5 3 6.5 5.8 6.5 7.6 9 8 12 8zM12 8c1.5-4 5.5-5 5.5-2.2C17.5 7.6 15 8 12 8z" /></svg>),
    layers: (<svg {...common}><path d="M12 3.5 21 8l-9 4.5L3 8z" /><path d="m3.5 12 8.5 4.3 8.5-4.3M3.5 16l8.5 4.3 8.5-4.3" /></svg>),
    toggles: (<svg {...common}><rect x="3" y="5" width="18" height="6" rx="3" /><circle cx="15" cy="8" r="1.6" /><rect x="3" y="13" width="18" height="6" rx="3" /><circle cx="9" cy="16" r="1.6" /></svg>),
    dashboard: (<svg {...common}><path d="M4 11.5h7V4H4zm9 0h7V4h-7zm-9 9h7v-7H4zm9 0h7v-7h-7z" /></svg>),
    heart: (<svg {...common}><path d="M12 20.5s-7.2-4.4-9.3-8.7C1.1 8.5 3.1 4.8 6.8 4.8c2.2 0 3.6 1.3 5.2 3 1.6-1.7 3-3 5.2-3 3.7 0 5.7 3.7 4.1 7-2.1 4.3-9.3 8.7-9.3 8.7z" /></svg>),
    'heart-filled': (<svg {...common} fill="currentColor"><path d="M12 20.5s-7.2-4.4-9.3-8.7C1.1 8.5 3.1 4.8 6.8 4.8c2.2 0 3.6 1.3 5.2 3 1.6-1.7 3-3 5.2-3 3.7 0 5.7 3.7 4.1 7-2.1 4.3-9.3 8.7-9.3 8.7z" /></svg>),
    more: (<svg {...common}><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></svg>),
    flag: (<svg {...common}><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></svg>),
    trash: (<svg {...common}><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5" /><path d="M10 11v5M14 11v5" /></svg>),
    feed: (<svg {...common}><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M7.5 9h9M7.5 12.5h9M7.5 16h5" /></svg>),
    home: (<svg {...common}><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V19h13V9.5" /><path d="M10 19v-6h4v6" /></svg>),
    users: (<svg {...common}><path d="M14.5 19a4 4 0 0 0-8 0" /><circle cx="10.5" cy="8.5" r="3.2" /><path d="M16 5.6a3.1 3.1 0 0 1 0 5.8M21 19a4 4 0 0 0-3-3.9" /></svg>),
    user: (<svg {...common}><path d="M16 19a4 4 0 0 0-8 0" /><circle cx="12" cy="8" r="3.5" /></svg>),
    edit: (<svg {...common}><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" /><path d="M13.5 6.5l4 4" /></svg>),
    gift: (<svg {...common}><rect x="5" y="10" width="14" height="9" rx="2" /><path d="M12 10v9M5 14h14M9 10V7.8A1.8 1.8 0 0 1 10.8 6h2.4A1.8 1.8 0 0 1 15 7.8V10" /><path d="M9 10h6" /></svg>),
    history: (<svg {...common}><path d="M4 12a8 8 0 1 0 2.5-5.7" /><path d="M4 4v4h4" /><path d="M12 8v4l2.7 1.8" /></svg>),
    controller: (<svg {...common}><path d="M7.2 9h9.6c2.1 0 3.6 1.6 4.1 4l.7 3.1c.4 1.8-1 3.4-2.8 3.4-1 0-1.8-.5-2.4-1.3l-1.2-1.7H8.8l-1.2 1.7c-.6.8-1.4 1.3-2.4 1.3-1.8 0-3.2-1.6-2.8-3.4l.7-3.1c.5-2.4 2-4 4.1-4Z" /><path d="M8 12v4M6 14h4M16.5 12.5h.01M19 15h.01" /></svg>),
    card: (<svg {...common}><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 10.5h17" /></svg>),
    bell: (<svg {...common}><path d="M12 4a4 4 0 0 1 4 4v2.4c0 1.4.5 2.8 1.4 3.8l.7.7H5.9l.7-.7A5.4 5.4 0 0 0 8 10.4V8a4 4 0 0 1 4-4Z" /><path d="M10 18a2 2 0 0 0 4 0" /></svg>),
    check: (<svg {...common}><path d="M5 12.5 9 16l10-10" /></svg>),
    bolt: (<svg {...common} fill="currentColor" stroke="none"><path d="M13.6 2.2 4.8 13.4c-.4.5 0 1.2.6 1.2h5.3l-1.6 6.9c-.2.8.8 1.2 1.3.6l8.8-11.2c.4-.5 0-1.2-.6-1.2h-5.3l1.6-6.9c.2-.8-.8-1.2-1.3-.6Z" /></svg>),
    refresh: (<svg {...common}><path d="M20 11a8 8 0 0 0-14.3-4.6L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M4 13a8 8 0 0 0 14.3 4.6l1.7-2.1" /><path d="M20 20v-4.5h-4.5" /></svg>),
    pending: (<svg {...common}><path d="M12 7v5l3 2" /><circle cx="12" cy="12" r="8" /><path d="M7 5.5A8.5 8.5 0 0 1 12 3.5" /></svg>),
    headset: (<svg {...common}><path d="M5 12a7 7 0 0 1 14 0v5.5a2.5 2.5 0 0 1-2.5 2.5H15v-7h2" /><path d="M5 12v5.5A2.5 2.5 0 0 0 7.5 20H9v-7H7" /><path d="M9 17v-3M15 17v-3" /></svg>),
    question: (<svg {...common}><circle cx="12" cy="12" r="8" /><path d="M9.3 9.6A2.8 2.8 0 0 1 12 7.5a2.7 2.7 0 0 1 2 4.7c-.8.7-1.5 1.1-1.8 2.2" /><circle cx="12" cy="16.8" r=".7" fill="currentColor" stroke="none" /></svg>),
    'saved-reply': (<svg {...common}><path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H12l-4.5 4v-4h-2a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" /><path d="M7.5 8.7h9M7.5 12.2h5.5" /></svg>),
    x: (<svg {...common}><path d="M6 6l12 12M18 6 6 18" /></svg>),
    copy: (<svg {...common}><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5" /><path d="M15.5 8.5V6A2 2 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></svg>),
    snow: (<svg {...common}><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2" /></svg>),
    plus: (<svg {...common}><path d="M12 5v14M5 12h14" /></svg>),
    filter: (<svg {...common}><path d="M4 7h16M7 12h10M10 17h4" /></svg>),
    download: (<svg {...common}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>),
    search: (<svg {...common}><circle cx="11" cy="11" r="5.5" /><path d="M16 16l4 4" /></svg>),
    calendar: (<svg {...common}><rect x="3.5" y="5.5" width="17" height="15" rx="2" /><path d="M8 3.5v4M16 3.5v4M3.5 9.5h17" /></svg>),
    camera: (<svg {...common}><path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.4" /></svg>),
    image: (<svg {...common}><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.5-4.5L7 19" /></svg>),
    diamond: (<svg {...common}><path d="M7 4.5h10l4 5.5-9 10-9-10 4-5.5ZM3 10h18M9.5 10 12 20l2.5-10M9.5 10 12 4.5l2.5 5.5" /></svg>),
    upload: (<svg {...common}><path d="M12 15V4m0 0 4 4m-4-4-4 4M5 18.5v.5h14v-.5" /></svg>),
    shield: (<svg {...common}><path d="M12 3.5 18 6v5.6c0 4.1-2.1 7.9-6 10.9-3.9-3-6-6.8-6-10.9V6l6-2.5Z" /><path d="M9.5 12.5 11 14l3.5-4" /></svg>),
    money: (<svg {...common}><path d="M12 3.5v17M16 7.5c0-1.5-1.8-2.5-4-2.5s-4 1-4 2.5 1.8 2.5 4 2.5 4 1 4 2.5-1.8 2.5-4 2.5-4-1-4-2.5" /></svg>),
    wallet: (<svg {...common}><path d="M4 8.2A2.7 2.7 0 0 1 6.7 5.5h9.6A2.7 2.7 0 0 1 19 8.2v.6h.3A2.2 2.2 0 0 1 21.5 11v5.3a2.7 2.7 0 0 1-2.7 2.7H6.7A2.7 2.7 0 0 1 4 16.3V8.2Z" fill="currentColor" fillOpacity="0.95" stroke="none" /><path d="m14.6 6 4.6-1.7" strokeWidth="1.6" /><circle cx="16.8" cy="13.5" r="1.5" fill="#170a2e" stroke="none" /></svg>),
    table: (<svg {...common}><path d="M4 7h16M4 12h16M4 17h16M8 4v16M16 4v16" /></svg>),
    chart: (<svg {...common}><path d="M5 18V7M12 18V4M19 18v-9" /><path d="M3.5 18.5h17" /></svg>),
    'tier-config': (<svg {...common}><path d="M12 4.5 18 7v4.7c0 3.4-1.8 6.5-6 9.3-4.2-2.8-6-5.9-6-9.3V7l6-2.5Z" /><path d="M9.5 11.3 11.1 12.9 14.8 9.2" /><path d="M8.5 15.5h7" /></svg>),
    reports: (<svg {...common}><path d="M5.5 18.5V9.5" /><path d="M11.5 18.5v-6" /><path d="M17.5 18.5v-11" /><path d="M3.5 18.5h17" /><path d="M8.5 5.5 11.5 8.5l3-3" /></svg>),
    audit: (<svg {...common}><path d="M8 4.5h8l3 3v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><path d="M8 4.5v4h8v-4" /><path d="M8.5 12.5h7M8.5 15.5h7" /><path d="M9.5 9.5h5" /></svg>),
    settings: (<svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.5 12a7.6 7.6 0 0 0-.1-1.1l2-1.5-2-3.4-2.5 1a7.8 7.8 0 0 0-1.9-1.1L14.5 3h-5l-.5 2.9a7.8 7.8 0 0 0-1.9 1.1l-2.5-1-2 3.4 2 1.5A7.6 7.6 0 0 0 4.5 12c0 .4 0 .7.1 1.1l-2 1.5 2 3.4 2.5-1c.6.5 1.2.9 1.9 1.1l.5 2.9h5l.5-2.9c.7-.2 1.3-.6 1.9-1.1l2.5 1 2-3.4-2-1.5c.1-.4.1-.7.1-1.1Z" /></svg>),
    star: (<svg {...common}><path d="m12 3 2.6 5.4 5.9.8-4.2 4.1 1 5.9L12 16.4l-5.3 2.8 1-5.9-4.2-4.1 5.9-.8L12 3Z" /></svg>),
    play: (<svg {...common}><path d="M7 4.500 19 12 7 19.500Z" /></svg>),
    crown: (<svg {...common}><path d="M4 8.5 8 12l4-6 4 6 4-3.5-1.4 9.5H5.4L4 8.5Z" /><path d="M5.5 19.5h13" /></svg>),
    alert: (<svg {...common}><path d="M12 4.5 19 17H5l7-12.5Z" /><path d="M12 9v4" /><circle cx="12" cy="15.5" r=".8" fill="currentColor" stroke="none" /></svg>),
    info: (<svg {...common}><circle cx="12" cy="12" r="8" /><path d="M12 10.5V16M12 7.8h.01" /></svg>),
    trophy: (<svg {...common}><path d="M7 4h10v3a5 5 0 0 1-10 0V4Zm0 0H5.5a2.5 2.5 0 0 0 0 5M17 4h1.5a2.5 2.5 0 0 1 0 5M12 15v3M9 20h6" /></svg>),
    chevron: (<svg {...common}><path d="m9 6 6 6-6 6" /></svg>),
    'chevron-left': (<svg {...common}><path d="m15 6-6 6 6 6" /></svg>),
    'chevron-up': (<svg {...common}><path d="m6 15 6-6 6 6" /></svg>),
    'chevron-down': (<svg {...common}><path d="m6 9 6 6 6-6" /></svg>),
    paperclip: (<svg {...common}><path d="m20 11.5-7.6 7.6a5 5 0 0 1-7.1-7.1l7.9-7.9a3.3 3.3 0 0 1 4.7 4.7l-7.9 7.9a1.7 1.7 0 0 1-2.4-2.4l7.3-7.3" /></svg>),
    send: (<svg {...common}><path d="M4 12 20 4l-4 16-4-6.5L4 12Z" /><path d="m12 13.5 8-9.5" /></svg>),
    menu: (<svg {...common}><path d="M4 7h16M4 12h16M4 17h16" /></svg>),
    spark: (<svg {...common}><path d="m12 2 2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2Z" /></svg>),
    phone: (<svg {...common}><path d="M7.1 4.5 9.2 8 7.5 9.7c1.1 2.3 2.8 4.1 5.1 5.1l1.7-1.7 3.5 2.1c.5.3.7.9.5 1.4l-.7 1.8c-.2.5-.7.8-1.2.8C9.8 18.6 5.4 14.2 4.8 7.6c0-.5.3-1 .8-1.2l1.8-.7c.5-.2 1.1 0 1.4.5Z" /></svg>),
    face: (<svg {...common}><path d="M3.5 8V6A2.5 2.5 0 0 1 6 3.5h2M16 3.5h2A2.5 2.5 0 0 1 20.5 6v2M20.5 16v2a2.5 2.5 0 0 1-2.5 2.5h-2M8 20.5H6A2.5 2.5 0 0 1 3.5 18v-2" /><path d="M8.5 8.8v1.4M15.5 8.8v1.4M12.3 8.8v4h-1M8.8 15.3a4.8 4.8 0 0 0 6.4 0" /></svg>),
    fingerprint: (<svg {...common}><path d="M5.6 5.9A9 9 0 0 1 18.4 5.9M3.6 12.2a8.4 8.4 0 0 1 16.8 0c0 1.5-.1 3-.4 4.4" /><path d="M6.7 17.8c.5-1.7.6-3.7.6-5.6a4.7 4.7 0 0 1 9.4 0c0 2.9-.4 5.5-1.3 7.9" /><path d="M12 12.2c0 3.2-.5 6-1.6 8.5M4 15.6l-.2.8" /></svg>),
    lock: (<svg {...common}><rect x="6" y="10" width="12" height="10" rx="2" /><path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3" /></svg>),
    eyeOff: (<svg {...common}><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.5 4.8 9 7-.2 1-1 2.3-2.2 3.5M6.2 6.2C4.4 7.4 3.3 9.2 3 12c.3 2.3 3.7 7 9 7 1.2 0 2.3-.2 3.3-.6" /></svg>),
    eye: (<svg {...common}><path d="M3 12s3.2-6 9-6 9 6 9 6-3.2 6-9 6-9-6-9-6Z" /><circle cx="12" cy="12" r="2.5" /></svg>),
    arrowRight: (<svg {...common}><path d="M4 12h15M13 6l6 6-6 6" /></svg>),
    logout: (<svg {...common}><path d="M9 7V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-2" /><path d="M10 12H3" /><path d="m6 9 3 3-3 3" /></svg>),
    mail: (<svg {...common}><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="m4.5 7 7.5 6 7.5-6" /></svg>),
    coins: (<svg {...common}><ellipse cx="12" cy="6" rx="6.5" ry="2.5" /><path d="M5.5 6v4c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5V6" /><path d="M5.5 10v4c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-4" /><path d="M5.5 14v4c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-4" /></svg>),
    gamepad: (<svg {...common}><path d="M7.2 8.5h9.6c2.1 0 3.6 1.6 4.1 4l.7 3.1c.4 1.8-1 3.4-2.8 3.4-1 0-1.8-.5-2.4-1.3l-1.2-1.7H8.8l-1.2 1.7c-.6.8-1.4 1.3-2.4 1.3-1.8 0-3.2-1.6-2.8-3.4l.7-3.1c.5-2.4 2-4 4.1-4Z" /><path d="M7 11v4M5 13h4M16.5 12.5h.01M19 15h.01" /></svg>),
    facebook: (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M13.5 8.5h-1c-.8 0-1.5.7-1.5 1.5v8M8.5 13h6" /></svg>),
    instagram: (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="12" cy="12" r="3.5" /><path d="M17.3 6.7h.01" /></svg>),
    telegram: (<svg {...common}><path d="m21 4-3.2 16-6.1-5.1-3.7 2.8.9-4.2L4 12l17-8Z" /><path d="m8.9 13.5 8.2-6.4" /></svg>),
    message: (<svg {...common}><path d="M4 5.5h16v10H9l-4 3v-13Z" /><path d="M8 9.5h8M8 12.5h5" /></svg>),
  }

  return icons[name] || icons.info
}

export function StatusBadge({ text, tone = 'info' }) {
  return <span className={`status-badge ${tone}`}>{text}</span>
}

export function TierBadge({ label }) {
  return <span className={`tier-badge ${tierMap[label] || 'tier-default'}`}>{label}</span>
}

export function StatCard({ title, value, note, tone = 'blue', picture }) {
  return (
    <div className={`stat-card ${tone}`}>
      {picture ? <span className="stat-picture is-row stat-card-picture" aria-hidden="true"><img src={picture} alt="" /></span> : <div className="stat-icon"><Icon name={tone === 'green' ? 'check' : tone === 'purple' ? 'upload' : tone === 'orange' ? 'alert' : 'user'} /></div>}
      <div className="stat-title">{title}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-note">{note}</div>
    </div>
  )
}

const tierMap = {
  Bronze: 'tier-bronze',
  Silver: 'tier-silver',
  Gold: 'tier-gold',
  Diamond: 'tier-diamond',
}

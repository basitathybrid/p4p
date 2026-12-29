import logo from '../../assets/championship-logo.png'

// The TV is drawn, so it stays sharp on every screen.
export function PrizeTv({ className }) {
  return (
    <svg className={className} viewBox="0 0 560 412" role="img" aria-label="A 55 inch Smart TV">
      <defs>
        <linearGradient id="champ-screen" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#160a4e" /><stop offset=".45" stopColor="#4a10a8" /><stop offset="1" stopColor="#1c0650" /></linearGradient>
        <linearGradient id="champ-wave" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#7a22e6" stopOpacity="0" /><stop offset=".6" stopColor="#a63dff" stopOpacity=".75" /><stop offset="1" stopColor="#e07bff" stopOpacity=".35" /></linearGradient>
        <linearGradient id="champ-side" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5b210c" /><stop offset=".25" stopColor="#2a0d33" /><stop offset="1" stopColor="#12051f" /></linearGradient>
        <linearGradient id="champ-rim" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#a65a12" /><stop offset=".3" stopColor="#ffd676" /><stop offset=".5" stopColor="#fff6cf" /><stop offset=".7" stopColor="#ffd676" /><stop offset="1" stopColor="#a65a12" /></linearGradient>
        <radialGradient id="champ-top"><stop stopColor="#ffca62" /><stop offset=".55" stopColor="#a2520f" /><stop offset="1" stopColor="#3a1230" /></radialGradient>
        <radialGradient id="champ-glow"><stop stopColor="#ff9d3c" stopOpacity=".95" /><stop offset=".45" stopColor="#d8389a" stopOpacity=".45" /><stop offset="1" stopColor="#7a22e6" stopOpacity="0" /></radialGradient>
        <radialGradient id="champ-dim"><stop stopColor="#0c0328" stopOpacity=".88" /><stop offset=".6" stopColor="#0c0328" stopOpacity=".6" /><stop offset="1" stopColor="#0c0328" stopOpacity="0" /></radialGradient>
        <clipPath id="champ-clip"><path d="M46 80 522 21v300L46 307z" /></clipPath>
      </defs>
      <ellipse cx="290" cy="190" rx="290" ry="200" fill="url(#champ-glow)" />
      <path d="M18 352v26c0 18 118 33 264 33s264-15 264-33v-26z" fill="url(#champ-side)" />
      <ellipse cx="282" cy="352" rx="264" ry="34" fill="url(#champ-top)" stroke="url(#champ-rim)" strokeWidth="5" />
      <path d="M20 380c10 17 122 29 262 29s252-12 262-29" fill="none" stroke="url(#champ-rim)" strokeWidth="2.5" opacity=".7" />
      <path d="m112 312-34 34M112 312l30 32M456 322l-32 32M456 322l36 30" stroke="#0b0713" strokeWidth="9" strokeLinecap="round" />
      <path d="M38 72 530 10v322L38 316z" fill="#0b0713" stroke="#6d5a86" strokeWidth="2" strokeLinejoin="round" />
      <g clipPath="url(#champ-clip)">
        <path d="M46 80 522 21v300L46 307z" fill="url(#champ-screen)" />
        <path d="M40 300C170 290 240 150 530 90v110C330 220 230 330 40 330z" fill="url(#champ-wave)" />
        <path d="M40 130C200 170 330 60 530 20v26C360 100 220 190 40 160z" fill="url(#champ-wave)" opacity=".5" />
        <ellipse cx="284" cy="184" rx="190" ry="135" fill="url(#champ-dim)" />
        <image href={logo} x="176" y="78" width="216" height="208" transform="rotate(-2.4 284 182)" />
        <path d="M46 80 330 45 180 312 46 307z" fill="#fff" opacity=".05" />
      </g>
      <path d="M38 72 530 10" stroke="#ffd08a" strokeWidth="2.5" />
    </svg>
  )
}

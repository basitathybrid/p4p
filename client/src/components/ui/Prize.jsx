import logo from '../../assets/championship-logo.png'
import config from '../../config'
import { isTv, prizeName } from '../../championship'

// The TV is drawn, so it stays sharp on every screen.
function Tv() {
  return (
    <>
      <defs>
        <linearGradient id="champ-screen" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#160a4e" /><stop offset=".45" stopColor="#4a10a8" /><stop offset="1" stopColor="#1c0650" /></linearGradient>
        <linearGradient id="champ-wave" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#7a22e6" stopOpacity="0" /><stop offset=".6" stopColor="#a63dff" stopOpacity=".75" /><stop offset="1" stopColor="#e07bff" stopOpacity=".35" /></linearGradient>
        <radialGradient id="champ-dim"><stop stopColor="#0c0328" stopOpacity=".88" /><stop offset=".6" stopColor="#0c0328" stopOpacity=".6" /><stop offset="1" stopColor="#0c0328" stopOpacity="0" /></radialGradient>
        <clipPath id="champ-clip"><path d="M46 80 522 21v300L46 307z" /></clipPath>
      </defs>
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
    </>
  )
}

// A prize that has no picture yet.
function Gift() {
  return (
    <>
      <defs>
        <linearGradient id="gift-box" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#a44dff" /><stop offset="1" stopColor="#4a12a0" /></linearGradient>
        <linearGradient id="gift-gold" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff3b8" /><stop offset=".5" stopColor="#ffc83d" /><stop offset="1" stopColor="#c27a10" /></linearGradient>
      </defs>
      <path d="M150 170h264v160c0 14-60 24-132 24s-132-10-132-24z" fill="url(#gift-box)" stroke="#d9a6ff" strokeWidth="2.5" />
      <path d="M256 172h52v181l-26 1-26-1z" fill="url(#gift-gold)" />
      <rect x="132" y="122" width="300" height="58" rx="9" fill="url(#gift-box)" stroke="#e7c6ff" strokeWidth="2.5" />
      <path d="M252 122h60v58h-60z" fill="url(#gift-gold)" />
      <path d="M282 122C244 40 150 26 158 78c5 32 72 44 124 44zM282 122c38-82 132-96 124-44-5 32-72 44-124 44z" fill="none" stroke="url(#gift-gold)" strokeWidth="20" strokeLinejoin="round" />
      <circle cx="282" cy="118" r="17" fill="url(#gift-gold)" />
    </>
  )
}

const addressOf = (picture) => picture.url || config.REST_API.Promos.Image('championship', picture)

// What the winner gets, on its gold stage: the staff's picture, or our drawing of the TV.
export function Prize({ rules, picture, className }) {
  return (
    <svg className={className} viewBox="0 0 560 412" role="img" aria-label={`The prize: ${prizeName(rules)}`}>
      <defs>
        <linearGradient id="champ-side" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#5b210c" /><stop offset=".25" stopColor="#2a0d33" /><stop offset="1" stopColor="#12051f" /></linearGradient>
        <linearGradient id="champ-rim" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#a65a12" /><stop offset=".3" stopColor="#ffd676" /><stop offset=".5" stopColor="#fff6cf" /><stop offset=".7" stopColor="#ffd676" /><stop offset="1" stopColor="#a65a12" /></linearGradient>
        <radialGradient id="champ-top"><stop stopColor="#ffca62" /><stop offset=".55" stopColor="#a2520f" /><stop offset="1" stopColor="#3a1230" /></radialGradient>
        <radialGradient id="champ-glow"><stop stopColor="#ff9d3c" stopOpacity=".95" /><stop offset=".45" stopColor="#d8389a" stopOpacity=".45" /><stop offset="1" stopColor="#7a22e6" stopOpacity="0" /></radialGradient>
        <clipPath id="champ-photo"><rect x="82" y="22" width="400" height="300" rx="16" /></clipPath>
      </defs>
      <ellipse cx="290" cy="190" rx="290" ry="200" fill="url(#champ-glow)" />
      <path d="M18 352v26c0 18 118 33 264 33s264-15 264-33v-26z" fill="url(#champ-side)" />
      <ellipse cx="282" cy="352" rx="264" ry="34" fill="url(#champ-top)" stroke="url(#champ-rim)" strokeWidth="5" />
      <path d="M20 380c10 17 122 29 262 29s252-12 262-29" fill="none" stroke="url(#champ-rim)" strokeWidth="2.5" opacity=".7" />
      {!picture ? isTv(rules) ? <Tv /> : <Gift />
        : picture.cutout ? <image href={addressOf(picture)} x="46" y="4" width="472" height="358" preserveAspectRatio="xMidYMax meet" />
          : (
            <>
              <path d="M150 318l-12 36M414 318l12 36" stroke="#0b0713" strokeWidth="9" strokeLinecap="round" />
              <image href={addressOf(picture)} x="82" y="22" width="400" height="300" preserveAspectRatio="xMidYMid slice" clipPath="url(#champ-photo)" />
              <rect x="82" y="22" width="400" height="300" rx="16" fill="none" stroke="url(#champ-rim)" strokeWidth="7" />
            </>
          )}
    </svg>
  )
}

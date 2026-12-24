import './TierPicture.css'

// Our own drawings for the four tiers, in the app's cream and gold circle: medals for
// Bronze, Silver and Gold, and a cut diamond for the top tier.
const MEDALS = {
  bronze: { rim: '#84451a', face: '#bf7038', star: '#f3c496', shine: '#eab383' },
  silver: { rim: '#8492a5', face: '#c6d0dc', star: '#ffffff', shine: '#f7fafc' },
  gold: { rim: '#f09a00', face: '#ffcf33', star: '#fff6c9', shine: '#fff0a8' },
}

function Diamond() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <g stroke="#2a1303" strokeWidth="2" strokeLinejoin="round">
        <path fill="#8fd6ff" d="M27 22 L8 45 L33 45 Z" />
        <path fill="#dcf5ff" d="M27 22 L50 22 L33 45 Z" />
        <path fill="#f6fdff" d="M50 22 L33 45 L67 45 Z" />
        <path fill="#b9e8ff" d="M50 22 L73 22 L67 45 Z" />
        <path fill="#5db7f7" d="M73 22 L92 45 L67 45 Z" />
        <path fill="#66c2fb" d="M8 45 L33 45 L50 92 Z" />
        <path fill="#b4e6ff" d="M33 45 L67 45 L50 92 Z" />
        <path fill="#2f8be0" d="M67 45 L92 45 L50 92 Z" />
      </g>
      <path fill="none" stroke="#2a1303" strokeWidth="4" strokeLinejoin="round" d="M27 22 H73 L92 45 L50 92 L8 45 Z" />
      <path fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" d="M31 28 L22 39 M40 53 L46 70" />
      <g fill="#ffd84a" stroke="#2a1303" strokeWidth="2" strokeLinejoin="round">
        <path d="M86 5 Q87.500 14 96 16 Q87.500 18 86 27 Q84.500 18 76 16 Q84.500 14 86 5 Z" />
        <path d="M14 66 Q15 72 21 73.500 Q15 75 14 81 Q13 75 7 73.500 Q13 72 14 66 Z" />
      </g>
    </svg>
  )
}

function Medal({ rim, face, star, shine }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <g stroke="#2a1303" strokeWidth="4" strokeLinejoin="round">
        <path fill="#8b3dff" d="M22 4 H42 L56 30 L38 40 Z" />
        <path fill="#b579ff" d="M78 4 H58 L44 30 L62 40 Z" />
        <circle cx="50" cy="60" r="36" fill={rim} />
        <circle cx="50" cy="60" r="27.500" fill={face} strokeWidth="2.500" />
      </g>
      <path fill="none" stroke={shine} strokeWidth="3.500" strokeLinecap="round" d="M29 53 Q32 43 41 38" />
      <path fill={star} stroke="#2a1303" strokeWidth="2.500" strokeLinejoin="round" d="M50 42 L55.500 53.500 L68 55 L59 64 L61 76.500 L50 70.500 L39 76.500 L41 64 L32 55 L44.500 53.500 Z" />
    </svg>
  )
}

export function TierPicture({ tier, className = '' }) {
  const medal = MEDALS[String(tier || 'Bronze').toLowerCase()]
  return <span className={`tier-picture${medal ? '' : ' is-diamond'} ${className}`}>{medal ? <Medal {...medal} /> : <Diamond />}</span>
}

export default TierPicture

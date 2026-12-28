import { useMemo } from 'react'
import { qrDrawing } from '../../perkPass'
import logo from '../../assets/play4perks-icon.png'
import './QrCode.css'

// A QR code with our lion in the middle, drawn (SVG) so it is sharp at every size.
export function QrCode({ text, label }) {
  const { size, squares, eyes, logo: middle } = useMemo(() => qrDrawing(text), [text])
  return (
    <svg className="qr-code" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={label}>
      <rect x="-3" y="-3" width={size + 6} height={size + 6} rx="3" fill="#fff" />
      <path d={squares} fill="#0d0118" shapeRendering="crispEdges" />
      {eyes.map(([x, y]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`} fill="#0d0118">
          <path fillRule="evenodd" d="M1.5 0h4A1.5 1.5 0 0 1 7 1.5v4A1.5 1.5 0 0 1 5.5 7h-4A1.5 1.5 0 0 1 0 5.5v-4A1.5 1.5 0 0 1 1.5 0zM1.5 1a.5.5 0 0 0-.5.5v4a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 .5-.5v-4a.5.5 0 0 0-.5-.5z" />
          <rect x="2" y="2" width="3" height="3" rx=".6" />
        </g>
      ))}
      <image href={logo} x={middle.at + 0.3} y={middle.at + 0.3} width={middle.wide - 0.6} height={middle.wide - 0.6} />
    </svg>
  )
}

import './DragonFire.css'

// The dragon on the Golden Dragon Lounge tile breathes fire every 3.5 seconds. The fire is made of
// small soft pieces that fly out of its mouth one after another: far red ones, orange ones and
// near yellow ones, then a few sparks and a little smoke. x and y are how far each one flies.
const spread = (count, make) => Array.from({ length: count }, (_, i) => make(i, i / count))
const wave = (i, step) => ((i * step) % 10) / 10 // 0 to 0.9, looks random but is always the same

const SECONDS = 3.5 // as in the CSS; `after` counts in a breath of 5

const PIECES = [
  ...spread(9, (i, k) => ({ is: 'red', x: -34 - wave(i, 7) * 18, y: -13 + wave(i, 3) * 33, size: 2.6 + wave(i, 7), after: 1.9 + k * 1.15 })),
  ...spread(12, (i, k) => ({ is: 'orange', x: -30 - wave(i, 3) * 18, y: -9 + wave(i, 7) * 24, size: 1.9 + wave(i, 3), after: 1.9 + k * 1.15 })),
  ...spread(16, (i, k) => ({ is: 'yellow', x: -20 - wave(i, 7) * 22, y: -5 + wave(i, 3) * 15, size: 1.4 + wave(i, 7) * 0.8, after: 1.9 + k * 1.15 })),
  ...spread(5, (i, k) => ({ is: 'spark', x: -32 - wave(i, 3) * 16, y: -26 + wave(i, 7) * 40, size: 1, after: 2 + k })),
  ...spread(2, (i) => ({ is: 'smoke', x: -8 - i * 5, y: -18 - i * 6, size: 2.4, after: 3.2 + i * 0.25 })),
]

export function DragonFire() {
  return (
    <span className="dragon-fire" aria-hidden="true">
      <b />
      {PIECES.map((piece, index) => (
        <i
          key={index}
          className={`is-${piece.is}`}
          style={{
            animationDelay: `${((piece.after * SECONDS) / 5).toFixed(2)}s`,
            '--x': piece.x.toFixed(1), '--y': piece.y.toFixed(1), '--size': piece.size.toFixed(2),
            '--turn': `${(wave(index, 7) * 100 - 45).toFixed(0)}deg`,
          }}
        />
      ))}
    </span>
  )
}

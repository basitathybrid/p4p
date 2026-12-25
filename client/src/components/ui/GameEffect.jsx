import './GameEffect.css'

// The small animation over a game's logo, one kind for each picture. Every piece is one moving
// dot: { is: how it looks, move, x and y in percent of the card, takes and after in seconds }.
const star = (x, y, after, gold = true) => ({ is: gold ? 'star is-gold' : 'star', move: 'twinkle', x, y, takes: 3.3, after })
const glow = (colour, x, y, takes) => ({ is: `glow is-${colour}`, move: 'pulse', x, y, takes, after: 0 })
const drift = (index, by) => (index % 2 ? by : -by)

const EFFECTS = {
  // Golden Dragon: the fire ball glows and sparks fly up.
  embers: [
    glow('fire', 12, 66, 2.4),
    ...[[10, 80, 0], [24, 86, 0.9], [78, 82, 0.4], [90, 74, 1.3], [52, 88, 1.8], [66, 86, 2.3]]
      .map(([x, y, after], i) => ({ is: 'ember', move: 'rise', x, y, takes: 2.8, after, dx: drift(i, 9), dy: 46 + i * 5 })),
  ],
  // Magic City: the crystal ball pulses and stars twinkle.
  magic: [
    glow('blue', 19, 48, 3),
    ...[[14, 18], [50, 10], [72, 22], [90, 34], [40, 80], [84, 72]].map(([x, y], i) => star(x, y, i * 0.6, false)),
  ],
  // Ultra Panda: bamboo leaves fall and the coins sparkle.
  leaves: [
    ...[[12, 0], [34, -6], [58, -4], [80, 0], [92, -6]].map(([x, y], i) => ({ is: 'leaf', move: 'fall', x, y, takes: 4.6, after: i * 0.85, dx: drift(i, 12), dy: 110 })),
    star(88, 24, 0.8), star(12, 70, 2),
  ],
  // VBlink: a neon frame and a sparkling crown.
  neon: [
    { is: 'neon', move: 'pulse-light', x: 0, y: 0, takes: 2.6, after: 0 },
    ...[[47, 14], [30, 40], [70, 30], [88, 66], [12, 28]].map(([x, y], i) => star(x, y, i * 0.55)),
  ],
  // 4 King Poker: the crown glows and card suits float up.
  suits: [
    glow('gold', 50, 46, 3.4),
    ...['♠', '♥', '♣', '♦', '♠'].map((suit, i) => ({ is: 'suit', move: 'rise', x: 10 + i * 19, y: 92, takes: 4.2, after: i * 0.8, dx: drift(i, 8), dy: 78, text: suit })),
  ],
}

export function GameEffect({ name }) {
  if (!EFFECTS[name]) return null
  return (
    <span className="game-effect" aria-hidden="true">
      {EFFECTS[name].map((piece, index) => (
        <i
          key={index}
          className={`ge-${piece.is}`}
          style={{
            left: `${piece.x}%`, top: `${piece.y}%`,
            animation: `ge-${piece.move} ${piece.takes}s ${piece.after}s infinite both`,
            '--dx': `${piece.dx || 0}px`, '--dy': `${piece.dy || 0}px`,
          }}
        >{piece.text}</i>
      ))}
    </span>
  )
}

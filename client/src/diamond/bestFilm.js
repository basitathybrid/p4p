// Two films of the king, about equally heavy to load: the sharp one, 1440 wide, in the newer kind of video, and one
// 1080 wide that every device plays. The sharp one only where the screen shows the difference and the device plays it well.
const SHARP = { contentType: 'video/mp4; codecs="hvc1.1.6.L150.B0"', width: 1440, height: 2884, bitrate: 3600000, framerate: 24 }

// How many real points of the screen he is wide at his biggest: 112 hundredths, 1.14 times as large (DiamondShow.css).
export function kingPoints(width, height, density = 1) {
  const picture = width > height && height <= 560 ? Math.min(height * .98, width * .49) : Math.min(width, height * .575)
  return picture * 1.12 * 1.14 * density
}

export async function bestFilm(sharp, plain) {
  if (kingPoints(window.innerWidth, window.innerHeight, window.devicePixelRatio) <= 1080) return plain
  try {
    const answer = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: SHARP })
    return answer.supported && answer.smooth ? sharp : plain
  } catch { return plain }
}

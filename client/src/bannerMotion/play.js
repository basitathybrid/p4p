import { GRID, averaged, greys, matchScene } from './match.js'
import { isEmpty, lookOf } from './look.js'
import { ANY, LOOP_SECONDS, sceneShader } from './scenes.js'

const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}'
const MAX_WIDTH = 1800
// Shown whole, on wide screens: that many more dots are not worth the work.
const MAX_WIDE = 1500
const FRAME_MS = 1000 / 31
const TRIES = 12
const EASE_SECONDS = 2
const TRY_AGAIN_MS = 250

function drawn(source, width, height, options) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', options)
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, width, height)
  return canvas
}

// Never more than halves the picture in one go: Safari skips pixels in a bigger step, which
// gives a rough picture that is quite unlike the one Chrome makes.
function shrunk(image, width, height) {
  let source = image
  let w = image.naturalWidth || image.width
  let h = image.naturalHeight || image.height
  while (w > width * 2 || h > height * 2) {
    w = Math.max(width, Math.ceil(w / 2))
    h = Math.max(height, Math.ceil(h / 2))
    source = drawn(source, w, h)
  }
  return drawn(source, width, height)
}

// The tiny copy is averaged here rather than by the browser, so it is the same in all of them.
const SMALL = [GRID[0] * 8, GRID[1] * 8]
function smallPixels(image, source = shrunk(image, ...SMALL)) {
  const small = drawn(source, ...SMALL, { willReadFrequently: true })
  return small.getContext('2d').getImageData(0, 0, ...SMALL).data
}

const signature = (pixels) => greys(averaged(pixels, SMALL[0], 8))
export const signatureOf = (image) => signature(smallPixels(image))

// A picture with a scene of its own gets that; any other gets the automatic one, suited to its colours.
// Null when the browser gave an empty picture.
// `ownScenes`: only Freeplay Kingz gets the scenes made for its banners. Any other room gets
// the automatic one, even for the same picture.
export function sceneFor(image, ownScenes) {
  const pixels = smallPixels(image)
  if (isEmpty(pixels)) return null
  const known = ownScenes ? matchScene(signature(pixels)) : null
  return known ? { scene: known } : { scene: ANY, look: lookOf(pixels) }
}

export function startScene(canvas, image, { scene, look }, onFirstFrame) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) return null
  // The whole banner at the size it is shown. Where the screen cuts off its sides, the canvas is
  // only as wide as what is left, so nothing out of sight is drawn.
  const shape = canvas.clientWidth / canvas.clientHeight || 3
  const ratio = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(Math.min(shape < 2.9 ? MAX_WIDTH : MAX_WIDE, Math.max(320, canvas.clientHeight * 3 * ratio)))
  const height = Math.round(width / 3)
  canvas.width = Math.min(width, Math.round(height * shape))
  canvas.height = height
  const picture = shrunk(image, width, height)
  if (isEmpty(smallPixels(image, picture))) return null

  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, sceneShader(scene)]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture)
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  if (look) {
    gl.uniform3f(gl.getUniformLocation(program, 'K'), look.gold, look.neon, look.dark)
    gl.uniform3f(gl.getUniformLocation(program, 'U'), ...look.tint)
  }
  gl.viewport(Math.round((canvas.width - width) / 2), 0, width, height)

  const time = gl.getUniformLocation(program, 't')
  const ease = gl.getUniformLocation(program, 'E')
  let frame = 0
  let last = -Infinity
  let started = null
  let shown = false
  const draw = (seconds) => {
    const begun = Math.min(1, seconds / EASE_SECONDS)
    gl.uniform1f(ease, begun * begun * (3 - 2 * begun))
    gl.uniform1f(time, seconds % LOOP_SECONDS)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  const tick = (now) => {
    frame = requestAnimationFrame(tick)
    if (now - last < FRAME_MS - 2) return
    last = now
    if (started === null) started = now
    draw((now - started) / 1000)
    if (!shown) {
      shown = true
      onFirstFrame?.()
    }
  }
  return {
    draw,
    play() { if (!frame) frame = requestAnimationFrame(tick) },
    pause() { cancelAnimationFrame(frame); frame = 0 },
    stop() { cancelAnimationFrame(frame); frame = 0; gl.getExtension('WEBGL_lose_context')?.loseContext() },
  }
}

// Plays the banner's animation in the canvas, only while it is on the screen. Whatever goes
// wrong, the canvas stays hidden and the still picture under it is what the player sees.
// It draws from the picture already on the page, so nothing is downloaded twice.
// Returns what to call to stop it.
export function animateBanner(canvas, image, onFirstFrame, ownScenes = false) {
  let stopped = false
  let player = null
  let observer = null
  let timer = 0
  const lost = (event) => { event.preventDefault(); canvas.style.visibility = 'hidden'; player?.pause() }
  canvas.addEventListener('webglcontextlost', lost)
  const start = (triesLeft) => {
    if (stopped) return
    // Covers are always made three times as wide as high; anything else would look stretched.
    if (Math.abs(image.naturalWidth / image.naturalHeight - 3) > 0.12) return
    const found = sceneFor(image, ownScenes)
    player = found && startScene(canvas, image, found, onFirstFrame)
    if (!player) {
      if (triesLeft > 1) timer = setTimeout(start, TRY_AGAIN_MS, triesLeft - 1)
      return
    }
    observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? player.play() : player.pause()))
    observer.observe(canvas)
  }
  image.decode().then(() => start(TRIES)).catch(() => {})
  return () => {
    stopped = true
    clearTimeout(timer)
    observer?.disconnect()
    canvas.removeEventListener('webglcontextlost', lost)
    player?.stop()
  }
}

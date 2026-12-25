import { GRID, greys, matchScene } from './match.js'
import { LOOP_SECONDS, sceneShader } from './scenes.js'

const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}'
const MAX_WIDTH = 1500
const FRAME_MS = 1000 / 31

function shrunk(image, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: width <= GRID[0] })
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  return canvas
}

// Shrunk in two steps, so the tiny copy is an even average however large the picture is.
export function signatureOf(image) {
  const tiny = shrunk(shrunk(image, GRID[0] * 8, GRID[1] * 8), ...GRID)
  return greys(tiny.getContext('2d').getImageData(0, 0, ...GRID).data)
}

async function loadPicture(src, signal) {
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error('no picture')
  const url = URL.createObjectURL(await response.blob())
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function startScene(canvas, image, scene, onFirstFrame) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) return null
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(Math.min(MAX_WIDTH, Math.max(320, canvas.clientWidth * ratio)))
  canvas.height = Math.round(canvas.width / 3)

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
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, shrunk(image, canvas.width, canvas.height))
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.viewport(0, 0, canvas.width, canvas.height)

  const time = gl.getUniformLocation(program, 't')
  let frame = 0
  let last = -Infinity
  let started = null
  let shown = false
  const draw = (seconds) => {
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
// Returns what to call to stop it.
export function animateBanner(canvas, src, onFirstFrame) {
  const abort = new AbortController()
  let player = null
  let observer = null
  const lost = (event) => { event.preventDefault(); canvas.style.visibility = 'hidden'; player?.pause() }
  canvas.addEventListener('webglcontextlost', lost)
  loadPicture(src, abort.signal).then((image) => {
    if (abort.signal.aborted) return
    const scene = Math.abs(image.naturalWidth / image.naturalHeight - 3) < 0.12 ? matchScene(signatureOf(image)) : null
    if (!scene) return
    player = startScene(canvas, image, scene, onFirstFrame)
    if (!player) return
    observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? player.play() : player.pause()))
    observer.observe(canvas)
  }).catch(() => {})
  return () => {
    abort.abort()
    observer?.disconnect()
    canvas.removeEventListener('webglcontextlost', lost)
    player?.stop()
  }
}

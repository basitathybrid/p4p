// The king and his lions really move: a silent video with his picture in the top two thirds and his shape, white on
// black and half as high, under it. Drawn together here, so the light and the diamonds are seen behind him on every phone. Without it
// (no WebGL, or a phone that saves its battery and plays no video) the still picture stays.
const CORNERS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x+1.,1.-p.y)*.5;gl_Position=vec4(p,0.,1.);}'
const PICTURE = 'precision mediump float;varying vec2 v;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(v.x,v.y*.6655)).rgb;float a=texture2D(t,vec2(v.x,.6675+v.y*.332)).r;a=clamp((a-.04)/.92,0.,1.);gl_FragColor=vec4(c*a,a);}'

function painter(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [kind, source] of [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, PICTURE]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(corner); gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value)
  return {
    draw(video) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
  }
}

// Plays the video `begin` seconds after `startedAt`, in step with the rest of the show, and calls `onMoving` when its
// first picture is drawn. What has not begun by `latest` seconds does not begin any more. Returns what stops it.
export function moveKing(canvas, video, { startedAt, begin, latest, onMoving }) {
  let frame = 0
  let moving = false
  let paint = null
  let drawn = 0
  let fresh = true // the film has a new picture: only then it is drawn, about 24 times a second and not 60 or 120
  try { paint = painter(canvas) } catch { /* the still picture stays */ }
  if (!paint) return () => {}
  const due = () => (performance.now() - startedAt) / 1000 - begin
  const draw = () => {
    if (!moving && due() + begin > latest) { video.pause(); return }
    if (!video.ended) frame = requestAnimationFrame(draw)
    if (video.readyState < 2 || (!fresh && !video.ended && performance.now() - drawn < 120)) return
    try {
      const late = due() - video.currentTime
      if (Math.abs(late) > .4 && due() < video.duration) video.currentTime = due()
      else video.playbackRate = late > .05 ? 1.15 : late < -.05 ? .88 : 1
      if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = Math.round(video.videoHeight / 1.5) }
      paint.draw(video)
      fresh = !tells
      drawn = performance.now()
      if (!moving) { moving = true; onMoving() }
    } catch { cancelAnimationFrame(frame) }
  }
  const tells = 'requestVideoFrameCallback' in video
  const listen = () => { fresh = true; if (tells) told = video.requestVideoFrameCallback(listen) }
  let told = 0
  listen()
  const timer = setTimeout(() => { video.play().then(draw).catch(() => {}) }, Math.max(0, -due() * 1000))
  return () => { clearTimeout(timer); cancelAnimationFrame(frame); if (tells) video.cancelVideoFrameCallback(told); video.pause() }
}

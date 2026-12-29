import { drawPart, openBannerImage, solidArea, toBlob } from './bannerImage'

// Gets the photo of a prize ready to upload. A photo on a plain background (as shops show their
// products) has it cut away, so the prize stands on the gold stage by itself; any other photo is
// shown whole in a gold frame.

const far = (data, at, [r, g, b]) => Math.max(Math.abs(data[at] - r), Math.abs(data[at + 1] - g), Math.abs(data[at + 2] - b))
const SAME = 14
const SOFT = 70

function edgePixels(width, height) {
  const edge = []
  for (let x = 0; x < width; x += 1) edge.push(x, (height - 1) * width + x)
  for (let y = 1; y < height - 1; y += 1) edge.push(y * width, y * width + width - 1)
  return edge
}

// 'clear' when the edges are see-through already, their color when they are plain, otherwise null.
export function backgroundOf(data, width, height) {
  const edge = edgePixels(width, height)
  if (edge.filter((i) => data[i * 4 + 3] < 40).length > edge.length * .6) return 'clear'
  const middle = (part) => edge.map((i) => data[i * 4 + part]).sort((a, b) => a - b)[edge.length >> 1]
  const color = [middle(0), middle(1), middle(2)]
  return edge.filter((i) => far(data, i * 4, color) <= SAME).length >= edge.length * .8 ? color : null
}

// Makes the background see-through, walking in from the edges, so the same color inside the
// prize stays. Changes `data`.
export function cutBackground(data, width, height, color) {
  const gone = new Uint8Array(width * height)
  const next = []
  const visit = (i) => { if (!gone[i] && far(data, i * 4, color) <= SAME) { gone[i] = 1; next.push(i) } }
  const around = (i, work) => {
    const x = i % width
    if (x > 0) work(i - 1)
    if (x < width - 1) work(i + 1)
    if (i >= width) work(i - width)
    if (i < width * (height - 1)) work(i + width)
  }
  edgePixels(width, height).forEach(visit)
  while (next.length) around(next.pop(), visit)
  // The line next to it is part background: soft, and without the background's color.
  const rim = new Set()
  for (let i = 0; i < gone.length; i += 1) if (gone[i]) around(i, (j) => { if (!gone[j]) rim.add(j) })
  for (const i of rim) {
    const solid = Math.min(1, Math.max(.15, far(data, i * 4, color) / SOFT))
    for (let part = 0; part < 3; part += 1) data[i * 4 + part] = Math.min(255, Math.max(0, (data[i * 4 + part] - color[part] * (1 - solid)) / solid))
    data[i * 4 + 3] = Math.round(data[i * 4 + 3] * solid)
  }
  for (let i = 0; i < gone.length; i += 1) if (gone[i]) data[i * 4 + 3] = 0
}

const fit = (width, height, side) => {
  const scale = Math.min(1, side / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
const pngOf = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
const FAILED = 'That picture could not be saved. Please pick a different one.'

async function cutOut(image, width, height, color) {
  const canvas = drawPart(image, { x: 0, y: 0, width, height }, fit(width, height, 1100))
  const context = canvas.getContext('2d')
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  if (color !== 'clear') {
    cutBackground(pixels.data, canvas.width, canvas.height, color)
    context.putImageData(pixels, 0, 0)
  }
  const part = solidArea(pixels.data, canvas.width, canvas.height)
  let blob = null
  for (const side of [760, 640, 520, 420]) {
    blob = await pngOf(drawPart(canvas, part, fit(part.width, part.height, side)))
    if (blob && blob.size <= 350 * 1024) break
  }
  if (!blob || blob.size > 1024 * 1024) throw new Error(FAILED)
  return blob
}

// The whole photo, 4 by 3, with a soft copy of itself where it does not reach.
async function framed(image, width, height) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 880, height: 660 })
  const context = canvas.getContext('2d')
  const whole = { x: 0, y: 0, width, height }
  context.imageSmoothingQuality = 'high'
  context.fillStyle = '#1a0a2e'
  context.fillRect(0, 0, 880, 660)
  context.drawImage(drawPart(image, whole, { width: 12, height: 9 }), 0, 0, 880, 660)
  const scale = Math.min(880 / width, 660 / height)
  context.drawImage(image, (880 - width * scale) / 2, (660 - height * scale) / 2, width * scale, height * scale)
  for (const quality of [.86, .78, .66]) {
    const blob = await toBlob(canvas, quality)
    if (blob && blob.size <= 200 * 1024) return blob
  }
  return toBlob(canvas, .5)
}

// Returns { blob, type, url, cutout, plain }: `plain` says that a background could be cut away.
export async function makePrizePicture(file, keepBackground = false) {
  const { image, width, height } = await openBannerImage(file)
  const small = drawPart(image, { x: 0, y: 0, width, height }, fit(width, height, 400))
  const color = backgroundOf(small.getContext('2d').getImageData(0, 0, small.width, small.height).data, small.width, small.height)
  const cutout = Boolean(color) && (color === 'clear' || !keepBackground)
  const blob = cutout ? await cutOut(image, width, height, color) : await framed(image, width, height)
  if (!blob) throw new Error(FAILED)
  return { file, blob, type: cutout ? 'image/png' : 'image/jpeg', url: URL.createObjectURL(blob), cutout, plain: Array.isArray(color) }
}

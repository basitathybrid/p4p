// Gets a cover photo ready to upload: any shape of photo is fitted to the cover's shape here in
// the browser, the way the master account placed it, and shrunk so it loads fast for players.

export const BANNER_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_INPUT_BYTES = 40 * 1024 * 1024
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const MAX_WIDTH = 2400
const KEEP_AS_IS_BYTES = 1.5 * 1024 * 1024

// Width and height after shrinking, keeping the shape (also used for Community Feed photos).
export function fitWidth(width, height, maxWidth = MAX_WIDTH) {
  if (width <= maxWidth) return { width, height }
  return { width: maxWidth, height: Math.round((height * maxWidth) / width) }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo could not be opened. Please pick a different one, or send it from your phone.')) }
    image.src = url
  })
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

export const COVER_RATIO = 3
export const MAX_ZOOM = 3
export const START_VIEW = { mode: 'fill', zoom: 1, x: 0.5, y: 0.5 }

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

// The part of the photo that shows: x and y run from 0 (left, top) to 1 (right, bottom).
export function coverCrop(width, height, { zoom = 1, x = 0.5, y = 0.5 } = {}) {
  const scale = clamp(zoom, 1, MAX_ZOOM)
  const cropWidth = Math.min(width, height * COVER_RATIO) / scale
  const cropHeight = cropWidth / COVER_RATIO
  return {
    sx: (width - cropWidth) * clamp(x, 0, 1),
    sy: (height - cropHeight) * clamp(y, 0, 1),
    sw: cropWidth,
    sh: cropHeight,
  }
}

// The view after the photo is dragged by dx, dy on a cover shown frameWidth wide.
export function dragView(view, dx, dy, width, height, frameWidth) {
  const { sw, sh } = coverCrop(width, height, view)
  const perPixel = sw / frameWidth
  const shift = (position, distance, room) => (room < 0.5 ? position : clamp(position - (distance * perPixel) / room, 0, 1))
  return { ...view, x: shift(view.x, dx, width - sw), y: shift(view.y, dy, height - sh) }
}

// Where the whole photo sits inside the cover.
export function wholeRect(width, height, coverWidth, coverHeight) {
  const scale = Math.min(coverWidth / width, coverHeight / height)
  const w = width * scale
  const h = height * scale
  return { x: (coverWidth - w) / 2, y: (coverHeight - h) / 2, w, h }
}

export function isCoverShape(width, height) {
  return Math.abs(width / height - COVER_RATIO) < 0.02
}

// Draws the cover. The preview and the saved picture both come from here, so they always match.
export function drawCover(canvas, image, view) {
  const context = canvas.getContext('2d')
  const { width, height } = canvas
  const { naturalWidth, naturalHeight } = image
  // Covers have no see-through parts; fill any with the app's dark purple instead of black.
  context.fillStyle = '#140b26'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (view.mode === 'whole') {
    // Soft copy of the photo behind it: drawn tiny, then stretched (works in every browser).
    const tiny = document.createElement('canvas')
    tiny.width = 24
    tiny.height = 8
    const crop = coverCrop(naturalWidth, naturalHeight)
    tiny.getContext('2d').drawImage(image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, 24, 8)
    context.drawImage(tiny, 0, 0, width, height)
    context.fillStyle = 'rgba(20, 11, 38, 0.45)'
    context.fillRect(0, 0, width, height)
    const rect = wholeRect(naturalWidth, naturalHeight, width, height)
    context.drawImage(image, rect.x, rect.y, rect.w, rect.h)
    return
  }
  const crop = coverCrop(naturalWidth, naturalHeight, view)
  context.drawImage(image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height)
}

// Opens the photo the person picked. Returns { file, image, width, height }.
export async function openBannerImage(file) {
  if (file.type && !file.type.startsWith('image/')) throw new Error('That is not a photo. Please pick a photo.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('That photo is too big. Please pick a different one.')
  const image = await loadImage(file)
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('That photo could not be opened. Please pick a different one.')
  return { file, image, width: image.naturalWidth, height: image.naturalHeight }
}

// Returns { blob, type } of the finished cover.
export async function makeCover({ file, image, width, height }, view) {
  const untouched = view.mode === 'fill' && view.zoom === 1
  if (untouched && isCoverShape(width, height) && BANNER_TYPES.includes(file.type) && file.size <= KEEP_AS_IS_BYTES && width <= MAX_WIDTH) {
    return { blob: file, type: file.type }
  }
  const shownWidth = view.mode === 'whole' ? Math.max(1500, width) : Math.max(1200, coverCrop(width, height, view).sw)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(Math.min(MAX_WIDTH, shownWidth))
  canvas.height = Math.round(canvas.width / COVER_RATIO)
  drawCover(canvas, image, view)
  let blob = null
  for (const quality of [0.88, 0.78, 0.68, 0.58]) {
    blob = await toBlob(canvas, quality)
    if (blob && blob.size <= MAX_UPLOAD_BYTES) break
  }
  if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error('That photo could not be saved. Please pick a different one.')
  return { blob, type: 'image/jpeg' }
}

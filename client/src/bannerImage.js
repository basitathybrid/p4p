// Gets a banner picture ready to upload: big pictures are shrunk in the browser so they load
// fast for players and stay under the server's 5 MB limit. Small ones are sent unchanged.

export const BANNER_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_INPUT_BYTES = 40 * 1024 * 1024
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const MAX_WIDTH = 2400
const KEEP_AS_IS_BYTES = 1.5 * 1024 * 1024

// Width and height after shrinking, keeping the shape.
export function fitWidth(width, height, maxWidth = MAX_WIDTH) {
  if (width <= maxWidth) return { width, height }
  return { width: maxWidth, height: Math.round((height * maxWidth) / width) }
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened. Try a JPG or PNG.')) }
    image.src = url
  })
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

// Returns { blob, type, width, height, originalBytes, shrunk }.
export async function prepareBannerImage(file) {
  if (!BANNER_TYPES.includes(file.type)) throw new Error('Choose a JPG, PNG or WebP picture.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('That picture is over 40 MB. Choose a smaller one.')
  const image = await loadImage(file)
  const original = { width: image.naturalWidth, height: image.naturalHeight }
  if (file.size <= KEEP_AS_IS_BYTES && original.width <= MAX_WIDTH) {
    return { blob: file, type: file.type, ...original, originalBytes: file.size, shrunk: false }
  }
  const size = fitWidth(original.width, original.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  // Banners have no see-through parts; fill any with the app's dark purple instead of black.
  context.fillStyle = '#140b26'
  context.fillRect(0, 0, size.width, size.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size.width, size.height)
  let blob = null
  for (const quality of [0.86, 0.78, 0.68, 0.58]) {
    blob = await toBlob(canvas, quality)
    if (blob && blob.size <= MAX_UPLOAD_BYTES) break
  }
  if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error('That picture is too large even after shrinking. Choose a smaller one.')
  return { blob, type: 'image/jpeg', ...size, originalBytes: file.size, shrunk: true }
}

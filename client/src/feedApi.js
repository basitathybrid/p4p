import { tokenRole } from './staffRole.js'
import { taskDone } from './taskDone.js'
import config from './config'
import { fitWidth } from './bannerImage'

// Community feed: requests, pictures and small helpers shared by the member and supervisor screens.

const BASE = config.REST_API.Feed.Base
export const MAX_POST_PICTURES = 20
export const MAX_POST_LENGTH = 3000
export const MAX_COMMENT_LENGTH = 1000

export function feedToken(role) {
  return localStorage.getItem(`p4p_${tokenRole(role)}_token`)
}

export async function feedRequest(role, path, { method = 'GET', body, raw, headers = {} } = {}) {
  const init = { method, headers: { Authorization: `Bearer ${feedToken(role)}`, ...headers }, cache: 'no-store' }
  if (raw) init.body = raw
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers['Content-Type'] = 'application/json'
  }
  const response = await fetch(`${BASE}${path}`, init)
  let data = {}
  try { data = await response.json() } catch { data = {} }
  if (!response.ok) {
    const error = new Error(data.message || 'Something went wrong. Please try again.')
    error.status = response.status
    error.code = data.code
    throw error
  }
  taskDone(role, method)
  return data
}

// Pictures need the login, so they are fetched once and kept in memory for this visit.
const imageCache = new Map()
export function loadFeedImage(role, id) {
  const key = `${role}:${id}`
  if (!imageCache.has(key)) {
    const promise = fetch(`${BASE}/images/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${feedToken(role)}` } })
      .then((response) => {
        if (!response.ok) throw new Error('Picture not available')
        return response.blob()
      })
      .then((blob) => URL.createObjectURL(blob))
    promise.catch(() => imageCache.delete(key))
    imageCache.set(key, promise)
  }
  return imageCache.get(key)
}

// A profile photo in the feed. Kept by version, so one person's photo is loaded once however
// many posts and comments they wrote.
export function loadFeedPhoto(role, photo) {
  const key = `${role}:photo:${photo.version}`
  if (!imageCache.has(key)) {
    const promise = fetch(`${BASE}/photos/${photo.path}?v=${photo.version}`, { headers: { Authorization: `Bearer ${feedToken(role)}` } })
      .then((response) => {
        if (!response.ok) throw new Error('Photo not available')
        return response.blob()
      })
      .then((blob) => URL.createObjectURL(blob))
    promise.catch(() => imageCache.delete(key))
    imageCache.set(key, promise)
  }
  return imageCache.get(key)
}

export function timeAgo(seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) {
    const hours = Math.floor(s / 3600)
    return `${hours} hour${hours === 1 ? '' : 's'} ago`
  }
  if (s < 172800) return 'Yesterday'
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} days ago`
  return new Date(Date.now() - s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const MAX_SIDE = 1600
const KEEP_AS_IS_BYTES = 500 * 1024
const TARGET_BYTES = 700 * 1024

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`"${file.name}" could not be opened. Try a JPG or PNG, or a screenshot.`))
    }
    image.src = url
  })
}

// Shrinks a phone photo before upload (about 1600 px on its longest side, usually 150-400 KB).
// Pictures the browser can open in other formats, like iPhone HEIC in Safari, become JPG.
export async function prepareFeedImage(file) {
  if (file.size > 40 * 1024 * 1024) throw new Error(`"${file.name}" is over 40 MB. Choose a smaller picture.`)
  const image = await loadImage(file)
  const width = image.naturalWidth
  const height = image.naturalHeight
  const keep = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    && file.size <= KEEP_AS_IS_BYTES && Math.max(width, height) <= MAX_SIDE
  if (keep) return { blob: file, type: file.type, width, height }

  const landscape = width >= height
  const size = landscape ? fitWidth(width, height, MAX_SIDE) : (() => {
    const flipped = fitWidth(height, width, MAX_SIDE)
    return { width: flipped.height, height: flipped.width }
  })()
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  context.fillStyle = '#140b26'
  context.fillRect(0, 0, size.width, size.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size.width, size.height)
  let blob = null
  for (const quality of [0.84, 0.76, 0.66, 0.56]) {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= TARGET_BYTES) break
  }
  if (!blob) throw new Error(`"${file.name}" could not be prepared. Try another picture.`)
  return { blob, type: 'image/jpeg', ...size }
}

export async function uploadFeedImage(role, prepared) {
  const data = await feedRequest(role, '/images', {
    method: 'POST',
    raw: prepared.blob,
    headers: { 'Content-Type': prepared.type, 'X-Image-Width': String(prepared.width), 'X-Image-Height': String(prepared.height) },
  })
  return data.image
}

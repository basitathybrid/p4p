import { fitWidth } from './bannerImage.js'

// Profile photos are shown small, in the top bar and beside every post and comment, so a large
// photo is shrunk before it is uploaded.
const LONGEST_SIDE = 640
const SMALL_ENOUGH = 200 * 1024

export function photoSize(width, height) {
  if (width >= height) return fitWidth(width, height, LONGEST_SIDE)
  const flipped = fitWidth(height, width, LONGEST_SIDE)
  return { width: flipped.height, height: flipped.width }
}

// If the browser cannot shrink it, the photo is sent as it is.
export async function shrinkProfilePhoto(file) {
  if (file.size <= SMALL_ENOUGH) return file
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = photoSize(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    context.fillStyle = '#140b26'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.86) })
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  } finally {
    URL.revokeObjectURL(url)
  }
}

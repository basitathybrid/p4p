// Reads QR codes from the camera, on every browser: iPhones have no reader of their own for pages.
const LOOK_EVERY_MS = 120
const SIDE = 520 // the middle square of the picture is read at this size

// Opens the back camera (a computer's only one). Throws the browser's error when it cannot.
export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera'), { name: 'NotFoundError' })
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } })
  video.srcObject = stream
  await video.play()
  const track = stream.getVideoTracks()[0]
  return {
    // People aim better at a computer's camera when it works like a mirror.
    mirrored: track.getSettings?.().facingMode !== 'environment',
    onEnded: (tell) => track.addEventListener('ended', tell),
    close: () => { stream.getTracks().forEach((one) => one.stop()); video.srcObject = null },
  }
}

// Calls onCode once with the first QR code it sees. Returns a function that stops looking.
export function watchForCode(video, onCode) {
  let stopped = false
  let timer = 0
  const canvas = document.createElement('canvas')
  canvas.width = SIDE
  canvas.height = SIDE
  const paper = canvas.getContext('2d', { willReadFrequently: true })
  const reader = import('jsqr').then((module) => module.default)
  const look = async () => {
    const read = await reader.catch(() => null)
    if (stopped) return
    if (!read) { stopped = true; onCode(null); return }
    const { videoWidth: width, videoHeight: height } = video
    if (width && height) {
      const side = Math.min(width, height)
      paper.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, SIDE, SIDE)
      const found = read(paper.getImageData(0, 0, SIDE, SIDE).data, SIDE, SIDE, { inversionAttempts: 'dontInvert' })
      if (found?.data) { stopped = true; onCode(found.data); return }
    }
    timer = window.setTimeout(look, LOOK_EVERY_MS)
  }
  look()
  return () => { stopped = true; window.clearTimeout(timer) }
}

export function cameraProblem(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'The camera is blocked. Allow the camera for Play4Perks in your browser’s settings, then try again.'
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'We could not find a camera on this device. Use your phone, or a handheld scanner below.'
  if (error?.name === 'NotReadableError') return 'Another app is using the camera. Close it, then try again.'
  return 'The camera did not open. Please try again.'
}

// An iPhone zooms the page in by itself when a box is tapped, and leaves it zoomed on the next pages.
// touch.css prevents that with 16px boxes, but not for somebody whose Safari shows pages smaller (the "aA"
// menu at 75%, say): there 16px counts as less. A largest size of 1 stops the zoom by itself, and an iPhone
// still zooms with two fingers. Android would block two fingers too, so only iPhones and iPads get it.
import { deviceOf } from './installApp.js'

export function viewportFor(content, { userAgent, touchPoints }) {
  if (!['iphone', 'ipad'].includes(deviceOf({ userAgent, touchPoints })) || /maximum-scale/.test(content)) return content
  return `${content}, maximum-scale=1`
}

export function stopBoxZoom() {
  const tag = document.querySelector('meta[name="viewport"]')
  if (!tag) return
  const { userAgent, maxTouchPoints } = window.navigator
  const content = viewportFor(tag.content, { userAgent, touchPoints: maxTouchPoints })
  if (content !== tag.content) tag.content = content
}

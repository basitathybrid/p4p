import { useEffect, useRef, useState } from 'react'
import { coverCrop, dragView, drawCover, isCoverShape, MAX_ZOOM, START_VIEW } from '../../bannerImage'
import './CoverPhotoEditor.css'

const PREVIEW_WIDTH = 1200

// A pop-up to place a photo on the cover: slide it, make it bigger, or show all of it.
// What is drawn here is exactly what gets saved.
export function CoverPhotoEditor({ photo, title, busy, error, onSave, onChooseAgain, onCancel }) {
  const { image, width, height } = photo
  const [view, setView] = useState(START_VIEW)
  const dialogRef = useRef(null)
  const canvasRef = useRef(null)
  const dragRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => { drawCover(canvasRef.current, image, view) }, [image, view])

  const whole = view.mode === 'whole'
  const fits = isCoverShape(width, height)
  const canMove = !whole && (!fits || view.zoom > 1)
  const blurry = (whole ? Math.max(width, height) : coverCrop(width, height, view).sw) < 700

  const move = (dx, dy) => setView((current) => dragView(current, dx, dy, width, height, canvasRef.current.clientWidth))

  function startDrag(event) {
    if (!canMove || busy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function drag(event) {
    const last = dragRef.current
    if (!last || last.id !== event.pointerId) return
    move(event.clientX - last.x, event.clientY - last.y)
    dragRef.current = { ...last, x: event.clientX, y: event.clientY }
  }

  function endDrag() { dragRef.current = null }

  function moveWithKeys(event) {
    const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key]
    if (!step || !canMove || busy) return
    event.preventDefault()
    move(...step)
  }

  return (
    <dialog
      ref={dialogRef}
      className="cover-editor"
      aria-labelledby="cover-editor-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}
    >
      <h2 id="cover-editor-title">{title}</h2>
      <p className="cover-editor-help">
        {whole
          ? 'Your whole photo shows. This is how it looks on a computer.'
          : canMove
            ? 'Slide the photo with your finger or mouse until it looks right. This is how it looks on a computer.'
            : 'Your photo fits perfectly. This is how it looks on a computer.'}
      </p>

      <div className="cover-editor-frame">
      <canvas
        ref={canvasRef}
        className={`cover-editor-photo${canMove ? ' can-move' : ''}`}
        width={PREVIEW_WIDTH}
        height={PREVIEW_WIDTH / 3}
        role="img"
        aria-label="Your photo as it looks on a computer. Use the arrow keys to move it."
        tabIndex={canMove ? 0 : -1}
        onPointerDown={startDrag}
        onPointerMove={drag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={moveWithKeys}
      />
      </div>
      <p className="cover-editor-phones">Phones show the part between the two lines, so keep words and faces there.</p>

      {!fits && (
        <div className="cover-editor-modes" role="group" aria-label="How the photo fits">
          <button type="button" aria-pressed={!whole} disabled={busy} onClick={() => setView((current) => ({ ...current, mode: 'fill' }))}>Fill the cover</button>
          <button type="button" aria-pressed={whole} disabled={busy} onClick={() => setView((current) => ({ ...current, mode: 'whole' }))}>Whole photo</button>
        </div>
      )}

      {!whole && (
        <label className="cover-editor-zoom">
          <span>Make it bigger</span>
          <input
            type="range"
            min="1"
            max={MAX_ZOOM}
            step="0.05"
            value={view.zoom}
            disabled={busy}
            onChange={(event) => { const zoom = Number(event.target.value); setView((current) => ({ ...current, zoom })) }}
          />
        </label>
      )}

      {blurry && <p className="cover-editor-warn">This photo is small, so it may look blurry.</p>}
      {error && <p className="cover-editor-error" role="alert">{error}</p>}

      <div className="cover-editor-actions">
        <button type="button" className="is-main" disabled={busy} onClick={() => onSave(view)}>{busy ? 'Please wait...' : 'Use this photo'}</button>
        <button type="button" disabled={busy} onClick={onChooseAgain}>Pick a different photo</button>
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </dialog>
  )
}

export default CoverPhotoEditor

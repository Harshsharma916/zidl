import { useEffect, useRef, useState } from 'react'
import type { Rect } from '@/capture/global'
import { normalizeRect } from '@/capture/image'
import styles from './Screenshot.module.css'

/** Smaller than this either way is a click, which cancels. */
const MIN_DRAG = 8

type Point = { x: number; y: number }

export default function ScreenshotLayer({
  busy,
  onSelect,
  onCancel,
}: {
  /** The capture is rendering: the selection steps aside. */
  busy: boolean
  onSelect: (rect: Rect) => void
  onCancel: () => void
}) {
  const [start, setStart] = useState<Point | null>(null)
  const [end, setEnd] = useState<Point | null>(null)
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel

  // Capture phase on window, ahead of everything else: a task drawer under the
  // layer also closes on Escape, and must not.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      cancelRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Tracked on window so a drag that leaves the window still ends.
  useEffect(() => {
    if (!start) return
    const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
    const move = (e: MouseEvent) => setEnd({ x: e.clientX, y: e.clientY })
    const up = (e: MouseEvent) => {
      const rect = normalizeRect(start, { x: e.clientX, y: e.clientY }, viewport())
      setStart(null)
      setEnd(null)
      if (rect.width < MIN_DRAG || rect.height < MIN_DRAG) cancelRef.current()
      else onSelect(rect)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [start, onSelect])

  const rect =
    start && end ? normalizeRect(start, end, { width: window.innerWidth, height: window.innerHeight }) : null

  return (
    <div
      className={`${styles.layer}${busy ? ` ${styles.busy}` : ''}${rect ? ` ${styles.dragging}` : ''}`}
      data-zidl-screenshot=""
      data-testid="zidl-screenshot"
      onMouseDown={(e) => {
        if (e.button !== 0 || busy) return
        e.preventDefault()
        setStart({ x: e.clientX, y: e.clientY })
        setEnd({ x: e.clientX, y: e.clientY })
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      {!start && !busy && <div className={styles.hint}>Drag to capture · Esc to cancel</div>}
      {rect && !busy && (
        <div
          className={styles.selection}
          data-testid="zidl-screenshot-selection"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          <span className={styles.size}>
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
    </div>
  )
}

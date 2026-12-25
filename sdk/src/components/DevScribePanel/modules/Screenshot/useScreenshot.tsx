import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { CaptureGlobal, CapturedImage, Rect } from '@/capture/global'
import { loadCapture } from '@/utils/loadCapture'
import ScreenshotLayer from './ScreenshotLayer'

export const SCREENSHOTTING_CLASS = 'zidl-screenshotting'

interface Pending {
  id: number
  resolve: (image: CapturedImage | null) => void
  reject: (error: unknown) => void
}

/**
 * One screenshot at a time, for every entry point. `take()` hides the rest of
 * Zidl, lets the reader drag a region, and settles with the image, or null when
 * they cancel. Asking again while one is running cancels it.
 */
export function useScreenshot({
  container,
  load = loadCapture,
}: {
  container: HTMLElement
  load?: () => Promise<CaptureGlobal>
}): { active: boolean; take: () => Promise<CapturedImage | null>; layer: ReactNode } {
  const pending = useRef<Pending | null>(null)
  const nextId = useRef(0)
  const [active, setActive] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    container.classList.toggle(SCREENSHOTTING_CLASS, active)
    return () => container.classList.remove(SCREENSHOTTING_CLASS)
  }, [container, active])

  // `id` pins a settle to the take() it belongs to: a render still running after
  // its take was cancelled must not answer the next one.
  const settle = useCallback((fn: (p: Pending) => void, id?: number) => {
    const p = pending.current
    if (id !== undefined && p?.id !== id) return
    pending.current = null
    setActive(false)
    setBusy(false)
    if (p) fn(p)
  }, [])

  const take = useCallback(() => {
    if (pending.current) {
      settle((p) => p.resolve(null))
      return Promise.resolve(null)
    }
    return new Promise<CapturedImage | null>((resolve, reject) => {
      pending.current = { id: ++nextId.current, resolve, reject }
      setActive(true)
    })
  }, [settle])

  const onSelect = useCallback(
    async (rect: Rect) => {
      const id = pending.current?.id
      if (id === undefined) return
      setBusy(true)
      try {
        const api = await load()
        const image = await api.captureRegion(window, rect)
        settle((p) => p.resolve(image), id)
      } catch (e) {
        settle((p) => p.reject(e), id)
      }
    },
    [load, settle],
  )

  // Unmounting mid-capture must not leave a caller waiting forever.
  useEffect(() => () => pending.current?.resolve(null), [])

  const layer = active ? (
    <ScreenshotLayer busy={busy} onSelect={onSelect} onCancel={() => settle((p) => p.resolve(null))} />
  ) : null

  return { active, take, layer }
}

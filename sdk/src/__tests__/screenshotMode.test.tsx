import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useEffect, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useScreenshot } from '@/components/DevScribePanel/modules/Screenshot'
import type { CaptureGlobal, CapturedImage } from '@/capture/global'
import { CaptureError } from '@/capture/errors'

const IMAGE: CapturedImage = { mediaType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', bytes: 3, width: 10, height: 10 }

let container: HTMLDivElement
let capture: { captureRegion: ReturnType<typeof vi.fn> }

beforeEach(() => {
  document.body.innerHTML = ''
  container = document.createElement('div')
  document.body.appendChild(container)
  capture = { captureRegion: vi.fn(async () => IMAGE) }
  Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
})

/** Starts a screenshot on mount and records how it settled. */
function Harness({ onSettled }: { onSettled: (r: { image?: CapturedImage | null; error?: unknown }) => void }) {
  const shot = useScreenshot({ container, load: async () => capture as unknown as CaptureGlobal })
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (started) return
    setStarted(true)
    shot.take().then(
      (image) => onSettled({ image }),
      (error) => onSettled({ error }),
    )
  }, [started, shot])
  return <>{shot.layer}</>
}

async function drag(from: [number, number], to: [number, number]) {
  const layer = screen.getByTestId('zidl-screenshot')
  // Separate acts: the window listeners attach once the press has rendered.
  await act(async () => void fireEvent.mouseDown(layer, { button: 0, clientX: from[0], clientY: from[1] }))
  await act(async () => void fireEvent.mouseMove(window, { clientX: to[0], clientY: to[1] }))
  await act(async () => void fireEvent.mouseUp(window, { button: 0, clientX: to[0], clientY: to[1] }))
}

describe('screenshot mode', () => {
  it('hides the rest of Zidl and explains itself until a drag starts', async () => {
    render(<Harness onSettled={() => {}} />)
    expect(container.classList.contains('zidl-screenshotting')).toBe(true)
    expect(screen.getByText(/Drag to capture/)).toBeInTheDocument()
    const layer = screen.getByTestId('zidl-screenshot')
    fireEvent.mouseDown(layer, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 120, clientY: 90 })
    expect(screen.queryByText(/Drag to capture/)).not.toBeInTheDocument()
    expect(screen.getByTestId('zidl-screenshot-selection')).toBeInTheDocument()
  })

  it('captures the dragged rect, in any direction, and steps aside', async () => {
    const settled = vi.fn()
    render(<Harness onSettled={settled} />)
    await drag([300, 200], [100, 50])
    expect(capture.captureRegion).toHaveBeenCalledWith(window, { x: 100, y: 50, width: 200, height: 150 })
    expect(settled).toHaveBeenCalledWith({ image: IMAGE })
    expect(screen.queryByTestId('zidl-screenshot')).not.toBeInTheDocument()
    expect(container.classList.contains('zidl-screenshotting')).toBe(false)
  })

  it.each([
    ['a click without a drag', async () => drag([100, 100], [104, 103])],
    ['Escape', async () => act(async () => void fireEvent.keyDown(window, { key: 'Escape' }))],
    ['a right click', async () => act(async () => void fireEvent.contextMenu(screen.getByTestId('zidl-screenshot')))],
  ])('cancels on %s', async (_name, cancel) => {
    const settled = vi.fn()
    render(<Harness onSettled={settled} />)
    await cancel()
    expect(capture.captureRegion).not.toHaveBeenCalled()
    expect(settled).toHaveBeenCalledWith({ image: null })
    expect(container.classList.contains('zidl-screenshotting')).toBe(false)
  })

  // A task drawer underneath also closes on Escape; the capture must swallow it.
  it('keeps Escape from reaching anything else', async () => {
    const other = vi.fn()
    window.addEventListener('keydown', other)
    render(<Harness onSettled={() => {}} />)
    await act(async () => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(other).not.toHaveBeenCalled()
    window.removeEventListener('keydown', other)
  })

  it('reports a capture that failed', async () => {
    capture.captureRegion.mockRejectedValueOnce(new CaptureError('too_large', 'x'))
    const settled = vi.fn()
    render(<Harness onSettled={settled} />)
    await drag([0, 0], [500, 500])
    expect(settled.mock.calls[0][0].error).toMatchObject({ kind: 'too_large' })
    expect(container.classList.contains('zidl-screenshotting')).toBe(false)
  })

  // The first capture.js load can be slow: Escape mid-render, then a new take,
  // must not be answered by the old render.
  it('ignores a render that finishes after its capture was cancelled', async () => {
    let finish: (img: CapturedImage) => void = () => {}
    capture.captureRegion.mockImplementationOnce(() => new Promise<CapturedImage>((r) => (finish = r)))
    const results: (CapturedImage | null)[] = []
    function Again() {
      const shot = useScreenshot({ container, load: async () => capture as unknown as CaptureGlobal })
      return (
        <>
          <button onClick={() => void shot.take().then((r) => results.push(r))}>go</button>
          {shot.layer}
        </>
      )
    }
    render(<Again />)
    await act(async () => void fireEvent.click(screen.getByText('go')))
    await drag([0, 0], [100, 100])
    await act(async () => void fireEvent.keyDown(window, { key: 'Escape' }))
    await act(async () => void fireEvent.click(screen.getByText('go')))
    await act(async () => finish(IMAGE))

    expect(results).toEqual([null])
    expect(screen.getByTestId('zidl-screenshot')).toBeInTheDocument()
  })

  it('cancels the running one when asked again, rather than stacking', async () => {
    const results: (CapturedImage | null)[] = []
    function Twice() {
      const shot = useScreenshot({ container, load: async () => capture as unknown as CaptureGlobal })
      return (
        <>
          <button onClick={() => void shot.take().then((r) => results.push(r))}>go</button>
          {shot.layer}
        </>
      )
    }
    render(<Twice />)
    await act(async () => void fireEvent.click(screen.getByText('go')))
    await act(async () => void fireEvent.click(screen.getByText('go')))
    // Both settle: the running one cancelled, the second press is that cancel.
    expect(results).toEqual([null, null])
    expect(screen.queryByTestId('zidl-screenshot')).not.toBeInTheDocument()
  })
})

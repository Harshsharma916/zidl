import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { createRef } from 'react'

let capturedExcalidrawAPI: ((api: any) => void) | null = null
vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: (props: any) => {
    // Defer the API handback to reproduce the mount race.
    capturedExcalidrawAPI = props.excalidrawAPI
    return null
  },
}))

import ExcalidrawMount, { type MountRef } from '../components/Excalidraw/ExcalidrawMount'

describe('ExcalidrawMount scroll buffering', () => {
  it('buffers a setScroll made before the API is ready and applies it once ready', () => {
    const ref = createRef<MountRef>()
    render(<ExcalidrawMount ref={ref} onChange={vi.fn()} />)

    // Host had already scrolled when draw mode was entered — pin arrives early.
    ref.current?.setScroll(-10, -900)

    const api = { updateScene: vi.fn(), setActiveTool: vi.fn() }
    expect(api.updateScene).not.toHaveBeenCalled()

    capturedExcalidrawAPI?.(api)

    expect(api.updateScene).toHaveBeenCalledWith({
      appState: { scrollX: -10, scrollY: -900, zoom: { value: 1 } },
    })
  })
})

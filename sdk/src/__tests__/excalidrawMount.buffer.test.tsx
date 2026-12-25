import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { createRef } from 'react'

let capturedExcalidrawAPI: ((api: any) => void) | null = null

vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: (props: any) => {
    // Do NOT call props.excalidrawAPI synchronously here — simulate the
    // real-world race where Excalidraw invokes it later (e.g. after mount).
    capturedExcalidrawAPI = props.excalidrawAPI
    return null
  },
}))

import ExcalidrawMount, { type MountRef } from '../components/Excalidraw/ExcalidrawMount'

describe('ExcalidrawMount tool buffering', () => {
  it('buffers setActiveTool calls made before the API is ready and applies them once it is', () => {
    const onChange = vi.fn()
    const ref = createRef<MountRef>()
    render(<ExcalidrawMount ref={ref} onChange={onChange} />)

    expect(capturedExcalidrawAPI).toBeTruthy()

    // User selects a tool before Excalidraw has handed back its API.
    ref.current?.setActiveTool('rectangle')

    const fakeApi = {
      updateScene: vi.fn(),
      setActiveTool: vi.fn(),
      getSceneElements: () => [],
      getAppState: () => ({}),
      getFiles: () => ({}),
    }

    // Not called yet — nothing to apply to.
    expect(fakeApi.setActiveTool).not.toHaveBeenCalled()

    // Excalidraw finally becomes ready.
    capturedExcalidrawAPI?.(fakeApi)

    expect(fakeApi.setActiveTool).toHaveBeenCalledWith({ type: 'rectangle' })
  })
})

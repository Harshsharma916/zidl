import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { createRef } from 'react'

const updateScene = vi.fn()
vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: (props: any) => {
    props.excalidrawAPI?.({
      updateScene,
      setActiveTool: vi.fn(),
      getSceneElements: () => [],
      getAppState: () => ({}),
      getFiles: () => ({}),
    })
    return null
  },
}))

import ExcalidrawMount, { type MountRef } from '../components/Excalidraw/ExcalidrawMount'

describe('ExcalidrawMount scroll offset', () => {
  it('setScroll pins the scene offset and locks zoom to 1 so drawings track host content', () => {
    const ref = createRef<MountRef>()
    render(<ExcalidrawMount ref={ref} onChange={vi.fn()} />)

    ref.current?.setScroll(-120, -340)

    expect(updateScene).toHaveBeenCalledWith({
      appState: { scrollX: -120, scrollY: -340, zoom: { value: 1 } },
    })
  })
})

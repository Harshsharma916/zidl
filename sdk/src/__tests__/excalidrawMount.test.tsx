import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { createRef } from 'react'

const onChangeCapture = vi.fn()
const updateScene = vi.fn()
vi.mock('@excalidraw/excalidraw', () => ({
  restoreElements: (els: object[]) => els.map((e) => ({ ...e, restored: true })),
  Excalidraw: (props: any) => {
    // expose the api + fire a change synchronously for the test
    props.excalidrawAPI?.({
      updateScene,
      setActiveTool: onChangeCapture,
      getSceneElements: () => [{ id: 'e1' }],
      getAppState: () => ({ viewBackgroundColor: 'transparent' }),
      getFiles: () => ({}),
    })
    props.onChange?.([{ id: 'e1' }], { viewBackgroundColor: 'transparent' }, {})
    return null
  },
}))

import ExcalidrawMount, { type MountRef } from '../components/Excalidraw/ExcalidrawMount'

describe('ExcalidrawMount', () => {
  it('forwards onChange as an ExcalidrawScene and maps tools via ref', () => {
    const onChange = vi.fn()
    const ref = createRef<MountRef>()
    render(<ExcalidrawMount ref={ref} onChange={onChange} />)

    expect(onChange).toHaveBeenCalledWith({
      elements: [{ id: 'e1' }],
      appState: { viewBackgroundColor: 'transparent' },
      files: {},
    })
    ref.current?.setActiveTool('rectangle')
    expect(onChangeCapture).toHaveBeenCalledWith({ type: 'rectangle' })
  })

  // Boards store drawings slimmed; Excalidraw needs the dropped fields back.
  it('restores a saved drawing before showing it', () => {
    const ref = createRef<MountRef>()
    render(<ExcalidrawMount ref={ref} onChange={vi.fn()} />)
    ref.current?.loadScene({ elements: [{ id: 'e1' }] })
    expect(updateScene).toHaveBeenLastCalledWith({ elements: [{ id: 'e1', restored: true }] })
    ref.current?.loadScene(null)
    expect(updateScene).toHaveBeenLastCalledWith({ elements: [] })
  })
})

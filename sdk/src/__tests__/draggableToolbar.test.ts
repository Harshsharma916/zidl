import { describe, it, expect, beforeEach } from 'vitest'
import { enableDraggableToolbar } from '../components/Excalidraw/modules/DraggableToolbar/draggableToolbar'
import { clampOffset, type Offset } from '../components/Excalidraw/utils/clampOffset'
import { readUiState } from '@/utils/uiState'

describe('clampOffset', () => {
  const vp = { width: 1000, height: 600 }
  const rect = { left: 400, top: 10, width: 200, height: 40 }

  it('returns the desired offset unchanged when the toolbar stays on-screen', () => {
    expect(clampOffset(rect, { x: 50, y: 100 }, vp, 8)).toEqual({ x: 50, y: 100 })
  })

  it('clamps so the toolbar cannot cross the left/top margin', () => {
    const c = clampOffset(rect, { x: -1000, y: -1000 }, vp, 8)
    expect(c).toEqual({ x: 8 - 400, y: 8 - 10 }) // left/top pinned to the margin
  })

  it('clamps so the toolbar cannot cross the right/bottom margin', () => {
    const c = clampOffset(rect, { x: 1000, y: 1000 }, vp, 8)
    expect(c).toEqual({ x: 1000 - 8 - 200 - 400, y: 600 - 8 - 40 - 10 })
  })

  it('pins to the near edge when the toolbar is wider than the free space', () => {
    const wide = { left: 0, top: 0, width: 2000, height: 40 }
    expect(clampOffset(wide, { x: 500, y: 0 }, vp, 8).x).toBe(8)
  })
})

describe('enableDraggableToolbar', () => {
  let root: HTMLElement

  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  const addToolbar = () => {
    const island = document.createElement('div')
    island.className = 'Island App-toolbar'
    const btn = document.createElement('button')
    btn.textContent = 'tool'
    island.appendChild(btn)
    root.appendChild(island)
    return island
  }

  const drag = (island: HTMLElement, from: Offset, to: Offset) => {
    const grip = island.querySelector('.zidl-toolbar-grip') as HTMLElement
    grip.dispatchEvent(new MouseEvent('pointerdown', { clientX: from.x, clientY: from.y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: to.x, clientY: to.y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: to.x, clientY: to.y, bubbles: true }))
  }

  it('injects a drag grip as the first child of the toolbar', () => {
    const island = addToolbar()
    enableDraggableToolbar(root)
    expect((island.firstElementChild as HTMLElement).className).toContain('zidl-toolbar-grip')
  })

  it('translates the toolbar as the grip is dragged (clamped to the viewport)', () => {
    const island = addToolbar()
    enableDraggableToolbar(root)
    drag(island, { x: 100, y: 100 }, { x: 160, y: 130 })
    expect(island.style.transform).toBe('translate(60px, 30px)')
  })

  it('docks vertical and flush-left when dragged to the left edge', () => {
    const island = addToolbar()
    enableDraggableToolbar(root)
    drag(island, { x: 100, y: 100 }, { x: 20, y: 200 }) // near the left edge
    expect(island.classList.contains('zidl-toolbar-vertical')).toBe(true)
    expect(island.style.left).toBe('8px')
  })

  it('undocks back to horizontal when dragged away from the left edge', () => {
    const island = addToolbar()
    enableDraggableToolbar(root)
    const grip = island.querySelector('.zidl-toolbar-grip') as HTMLElement
    grip.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, bubbles: true }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 20, clientY: 200, bubbles: true }))
    expect(island.classList.contains('zidl-toolbar-vertical')).toBe(true)
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400, clientY: 200, bubbles: true }))
    expect(island.classList.contains('zidl-toolbar-vertical')).toBe(false)
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 400, clientY: 200, bubbles: true }))
  })

  it('injects the grip even when the toolbar appears after enabling (observer)', async () => {
    enableDraggableToolbar(root)
    const island = addToolbar()
    await new Promise((r) => setTimeout(r, 0))
    expect(island.querySelector('.zidl-toolbar-grip')).toBeTruthy()
  })

  it('reset() returns the toolbar to its default position', () => {
    const island = addToolbar()
    const { reset } = enableDraggableToolbar(root)
    drag(island, { x: 100, y: 100 }, { x: 160, y: 130 })
    expect(island.style.transform).toBe('translate(60px, 30px)')
    reset()
    expect(island.style.transform).toBe('')
    // a subsequent drag starts from the default position, not the old offset
    drag(island, { x: 100, y: 100 }, { x: 120, y: 110 })
    expect(island.style.transform).toBe('translate(20px, 10px)')
  })

  it('cleanup removes the grip', () => {
    const island = addToolbar()
    const { cleanup } = enableDraggableToolbar(root)
    expect(island.querySelector('.zidl-toolbar-grip')).toBeTruthy()
    cleanup()
    expect(island.querySelector('.zidl-toolbar-grip')).toBeFalsy()
  })

  it('restores a saved free-float offset on enable', () => {
    localStorage.setItem(
      'zidl.ui',
      JSON.stringify({ toolbar: { x: 120, y: 40, docked: false, dockTop: 60 } }),
    )
    const island = addToolbar()
    const tb = enableDraggableToolbar(root)

    expect(island.style.transform).toBe('translate(120px, 40px)')
    tb.cleanup()
  })

  it('clamps a restored offset that falls outside the current viewport', () => {
    localStorage.setItem(
      'zidl.ui',
      JSON.stringify({ toolbar: { x: 5000, y: 5000, docked: false, dockTop: 60 } }),
    )
    const island = addToolbar()
    const tb = enableDraggableToolbar(root)

    // jsdom: zero-sized rects in a 1024x768 viewport, margin 8.
    expect(island.style.transform).toBe('translate(1016px, 760px)')
    tb.cleanup()
  })

  it('restores the docked state', () => {
    localStorage.setItem(
      'zidl.ui',
      JSON.stringify({ toolbar: { x: 0, y: 0, docked: true, dockTop: 200 } }),
    )
    const island = addToolbar()
    const tb = enableDraggableToolbar(root)

    expect(island.classList.contains('zidl-toolbar-vertical')).toBe(true)
    expect(island.style.top).toBe('200px')
    tb.cleanup()
  })

  it('persists the position when a drag ends', () => {
    const island = addToolbar()
    const tb = enableDraggableToolbar(root)
    drag(island, { x: 300, y: 300 }, { x: 340, y: 330 })

    const saved = readUiState()
    expect(saved.toolbar).toEqual({ x: 40, y: 30, docked: false, dockTop: 60 })
    tb.cleanup()
  })
})

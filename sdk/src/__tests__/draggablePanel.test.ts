import { describe, it, expect, beforeEach } from 'vitest'
import { enableDraggablePanel } from '../components/Excalidraw/modules/DraggablePanel/draggablePanel'
import type { Offset } from '../components/Excalidraw/utils/clampOffset'
import { writeSlice } from '@/utils/store'
import { readUiState } from '@/utils/uiState'

describe('enableDraggablePanel', () => {
  let root: HTMLElement

  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  // Mirrors Excalidraw's selected-shape panel: `.App-menu__left` wrapping the
  // property columns as a child element.
  const addPanel = () => {
    const panel = document.createElement('div')
    panel.className = 'Island App-menu__left'
    const body = document.createElement('div')
    body.className = 'panelColumn'
    body.textContent = 'stroke / background / fill'
    panel.appendChild(body)
    root.appendChild(panel)
    return { panel, body }
  }

  const drag = (panel: HTMLElement, from: Offset, to: Offset) => {
    const grip = panel.querySelector('.zidl-panel-grip') as HTMLElement
    grip.dispatchEvent(new MouseEvent('pointerdown', { clientX: from.x, clientY: from.y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: to.x, clientY: to.y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: to.x, clientY: to.y, bubbles: true }))
  }

  it('injects a header as the first child of the panel', () => {
    const { panel } = addPanel()
    enableDraggablePanel(root)
    expect((panel.firstElementChild as HTMLElement).className).toContain('zidl-panel-header')
    expect(panel.querySelector('.zidl-panel-grip')).toBeTruthy()
    expect(panel.querySelector('.zidl-panel-btn')).toBeTruthy()
  })

  it('translates the panel as the grip is dragged (clamped to the viewport)', () => {
    const { panel } = addPanel()
    enableDraggablePanel(root)
    drag(panel, { x: 100, y: 100 }, { x: 160, y: 130 })
    expect(panel.style.transform).toBe('translate(60px, 30px)')
  })

  it('collapse toggle folds the panel and flips back on a second click', () => {
    const { panel } = addPanel()
    enableDraggablePanel(root)
    const collapseBtn = panel.querySelector('.zidl-panel-btn') as HTMLElement // first button

    collapseBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(panel.classList.contains('zidl-panel-collapsed')).toBe(true)

    collapseBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(panel.classList.contains('zidl-panel-collapsed')).toBe(false)
  })

  it('close button hides the panel', () => {
    const { panel } = addPanel()
    enableDraggablePanel(root)
    const closeBtn = panel.querySelectorAll('.zidl-panel-btn')[1] as HTMLElement
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(panel.style.display).toBe('none')
  })

  it('injects the header even when the panel appears after enabling (observer)', async () => {
    enableDraggablePanel(root)
    const { panel } = addPanel()
    await new Promise((r) => setTimeout(r, 0))
    expect(panel.querySelector('.zidl-panel-header')).toBeTruthy()
  })

  it('restores a saved offset and collapsed state on enable', () => {
    writeSlice('ui', { panel: { x: 120, y: 40, collapsed: true } })
    const { panel } = addPanel()
    const p = enableDraggablePanel(root)

    expect(panel.style.transform).toBe('translate(120px, 40px)')
    expect(panel.classList.contains('zidl-panel-collapsed')).toBe(true)
    p.cleanup()
  })

  it('clamps a restored offset that falls outside the current viewport', () => {
    writeSlice('ui', { panel: { x: 5000, y: 5000, collapsed: false } })
    const { panel } = addPanel()
    const p = enableDraggablePanel(root)

    // jsdom: zero-sized rects in a 1024x768 viewport, margin 8.
    expect(panel.style.transform).toBe('translate(1016px, 760px)')
    p.cleanup()
  })

  it('persists position and collapsed state', () => {
    const { panel } = addPanel()
    const p = enableDraggablePanel(root)
    drag(panel, { x: 300, y: 300 }, { x: 340, y: 330 })
    ;(panel.querySelector('.zidl-panel-btn') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    )

    const saved = readUiState()
    expect(saved.panel).toEqual({ x: 40, y: 30, collapsed: true })
    p.cleanup()
  })

  it('cleanup removes the header and clears applied state', () => {
    const { panel } = addPanel()
    const p = enableDraggablePanel(root)
    expect(panel.querySelector('.zidl-panel-header')).toBeTruthy()
    p.cleanup()
    expect(panel.querySelector('.zidl-panel-header')).toBeFalsy()
    expect(panel.classList.contains('zidl-panel-collapsed')).toBe(false)
    expect(panel.style.transform).toBe('')
  })
})

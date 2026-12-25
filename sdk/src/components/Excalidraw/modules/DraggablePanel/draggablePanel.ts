// Adds a header to Excalidraw's selected-shape properties panel (`.App-menu__left`)
// with three controls:
//   - a drag grip to move the panel out of the way (free-float, clamped to the
//     viewport, mirroring the toolbar grip)
//   - a collapse toggle that folds the panel to just its header
//   - a close button that dismisses the panel for the current selection
// Excalidraw re-creates the panel whenever the selection changes, so a
// MutationObserver re-injects the header and re-applies the committed offset and
// collapsed state — both persisted via `zidl.ui` so they survive re-renders and
// reloads. Close is intentionally per-appearance (not persisted): the panel
// returns the next time Excalidraw mounts it (re-select a shape / pick a tool).

import { readUiState, writeUiState } from '@/utils/uiState'
import { clampOffset, type Offset } from '../../utils/clampOffset'
import { icons } from '../../utils/lucideIcons'

const HEADER_CLASS = 'zidl-panel-header'
const COLLAPSED_CLASS = 'zidl-panel-collapsed'
const MARGIN = 8

export interface DraggablePanel {
  /** Remove the header, stop observing, and clear any applied transform/state. */
  cleanup(): void
}

export function enableDraggablePanel(root: ParentNode): DraggablePanel {
  const doc = (root as unknown as { ownerDocument?: Document }).ownerDocument ?? document
  const win = doc.defaultView ?? window

  // Committed state, preserved across re-injections and restored from storage.
  const saved = readUiState().panel
  let offset: Offset = { x: saved.x, y: saved.y }
  let collapsed = saved.collapsed
  let panel: HTMLElement | null = null
  let detachDrag: (() => void) | null = null

  const persist = () => writeUiState({ panel: { x: offset.x, y: offset.y, collapsed } })

  const applyOffset = (el: HTMLElement) => {
    el.style.transform = offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : ''
  }
  const applyCollapsed = (el: HTMLElement, btn: HTMLElement) => {
    el.classList.toggle(COLLAPSED_CLASS, collapsed)
    btn.innerHTML = collapsed ? icons.chevronDown : icons.chevronUp
    btn.title = collapsed ? 'Expand' : 'Collapse'
  }

  const mkBtn = (label: string, html: string, onClick: () => void) => {
    const b = doc.createElement('button')
    b.type = 'button'
    b.className = 'zidl-panel-btn'
    b.setAttribute('aria-label', label)
    b.title = label
    b.innerHTML = html
    // Keep the button from starting a drag or reaching the canvas.
    b.addEventListener('pointerdown', (e) => e.stopPropagation())
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      onClick()
    })
    return b
  }

  const attach = (el: HTMLElement) => {
    panel = el
    // A position saved on a wider/taller viewport can land off-screen, so
    // re-clamp against the panel's zero-offset box before applying.
    el.style.transform = ''
    const r = el.getBoundingClientRect()
    if (offset.x || offset.y) {
      const base = { left: r.left, top: r.top, width: r.width, height: r.height }
      offset = clampOffset(base, offset, { width: win.innerWidth, height: win.innerHeight }, MARGIN)
    }
    applyOffset(el)

    const header = doc.createElement('div')
    header.className = HEADER_CLASS

    const grip = doc.createElement('div')
    grip.className = 'zidl-panel-grip'
    grip.setAttribute('role', 'button')
    grip.setAttribute('aria-label', 'Move properties panel')
    grip.textContent = '⠿'

    const title = doc.createElement('span')
    title.className = 'zidl-panel-title'
    title.textContent = 'Properties'

    const collapseBtn = mkBtn('Collapse', '', () => {
      collapsed = !collapsed
      if (panel) applyCollapsed(panel, collapseBtn)
      persist()
    })
    const closeBtn = mkBtn('Close', icons.x, () => {
      if (panel) panel.style.display = 'none'
    })

    header.append(grip, title, collapseBtn, closeBtn)
    el.insertBefore(header, el.firstChild)
    applyCollapsed(el, collapseBtn)

    // Drag (free-float, clamped) — mirrors the toolbar grip, without docking.
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const rect = el.getBoundingClientRect()
      const base = {
        left: rect.left - offset.x,
        top: rect.top - offset.y,
        width: rect.width,
        height: rect.height,
      }
      const anchorX = e.clientX
      const anchorY = e.clientY
      const anchorOffset = { ...offset }
      grip.setPointerCapture?.(e.pointerId)

      const onMove = (ev: PointerEvent) => {
        const desired = {
          x: anchorOffset.x + (ev.clientX - anchorX),
          y: anchorOffset.y + (ev.clientY - anchorY),
        }
        offset = clampOffset(base, desired, { width: win.innerWidth, height: win.innerHeight }, MARGIN)
        applyOffset(el)
      }
      const onUp = (ev: PointerEvent) => {
        win.removeEventListener('pointermove', onMove, true)
        win.removeEventListener('pointerup', onUp, true)
        grip.releasePointerCapture?.(ev.pointerId)
        persist()
      }
      win.addEventListener('pointermove', onMove, true)
      win.addEventListener('pointerup', onUp, true)
    }
    grip.addEventListener('pointerdown', onPointerDown as EventListener)
    detachDrag = () => grip.removeEventListener('pointerdown', onPointerDown as EventListener)
  }

  const ensure = () => {
    const el = root.querySelector('.App-menu__left') as HTMLElement | null
    if (el && !el.querySelector('.' + HEADER_CLASS)) attach(el)
  }

  const observer = new MutationObserver(ensure)
  observer.observe(root as Node, { childList: true, subtree: true })
  ensure()

  return {
    cleanup() {
      observer.disconnect()
      detachDrag?.()
      if (panel) {
        panel.querySelector('.' + HEADER_CLASS)?.remove()
        panel.classList.remove(COLLAPSED_CLASS)
        panel.style.transform = ''
        panel.style.display = ''
      }
      panel = null
    },
  }
}

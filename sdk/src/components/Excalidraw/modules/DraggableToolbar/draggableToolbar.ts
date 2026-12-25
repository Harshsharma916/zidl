// Makes Excalidraw's tool toolbar draggable by a small grip injected at its left
// edge. The grip lives inside the `.App-toolbar` Island, so translating the
// Island moves the grip and the buttons together. A MutationObserver (re)injects
// the grip whenever the toolbar (re)appears — Excalidraw re-renders it on tool
// changes and can remount it on layout breakpoints. Position, dock state, and
// dock offset persist across mounts and reloads via `zidl.ui`; a restored
// position is re-clamped to the current viewport.

import { readUiState, writeUiState } from '@/utils/uiState'
import { clampOffset, type Offset, type Rect } from '../../utils/clampOffset'

const GRIP_CLASS = 'zidl-toolbar-grip'
const VERTICAL_CLASS = 'zidl-toolbar-vertical'
const MARGIN = 8
// Cursor within SNAP px of the left edge docks the toolbar (vertical, flush
// left); it must move back past UNSNAP to undock (hysteresis avoids flicker).
const SNAP = 56
const UNSNAP = 84

export interface DraggableToolbar {
  /** Return the toolbar to its default (centered) position. */
  reset(): void
  /** Remove the grip, stop observing, and clear any applied transform. */
  cleanup(): void
}

export function enableDraggableToolbar(root: ParentNode): DraggableToolbar {
  const doc = (root as unknown as { ownerDocument?: Document }).ownerDocument ?? document
  const win = doc.defaultView ?? window

  // Committed state, preserved across re-injections so the toolbar keeps its
  // position/orientation through Excalidraw re-renders — and restored from
  // storage so it survives a reload.
  const saved = readUiState().toolbar
  let offset: Offset = { x: saved.x, y: saved.y } // free-float translate
  let docked = saved.docked // docked flush-left & vertical
  let dockTop = saved.dockTop // committed docked top (px)
  let grip: HTMLElement | null = null
  let island: HTMLElement | null = null
  let detachDrag: (() => void) | null = null

  const applyFree = (el: HTMLElement, o: Offset) => {
    el.classList.remove(VERTICAL_CLASS)
    el.style.left = ''
    el.style.top = ''
    el.style.transform = o.x || o.y ? `translate(${o.x}px, ${o.y}px)` : ''
  }
  const applyDocked = (el: HTMLElement) => {
    el.classList.add(VERTICAL_CLASS) // owns position:fixed / vertical layout
    el.style.left = `${MARGIN}px`
    el.style.top = `${dockTop}px`
  }
  const applyState = (el: HTMLElement) => (docked ? applyDocked(el) : applyFree(el, offset))
  const persist = () => writeUiState({ toolbar: { x: offset.x, y: offset.y, docked, dockTop } })

  const attach = (el: HTMLElement) => {
    island = el
    // A position restored from a different viewport can land off-screen, so
    // re-clamp before applying. The element carries no transform yet, so its
    // rect is the zero-offset base.
    const r = el.getBoundingClientRect()
    if (docked) {
      const maxTop = Math.max(MARGIN, win.innerHeight - r.height - MARGIN)
      dockTop = Math.min(Math.max(dockTop, MARGIN), maxTop)
    } else if (offset.x || offset.y) {
      const base = { left: r.left, top: r.top, width: r.width, height: r.height }
      offset = clampOffset(base, offset, { width: win.innerWidth, height: win.innerHeight }, MARGIN)
    }
    applyState(el)

    grip = doc.createElement('div')
    grip.className = GRIP_CLASS
    grip.setAttribute('role', 'button')
    grip.setAttribute('aria-label', 'Move toolbar')
    grip.textContent = '⠿'
    el.insertBefore(grip, el.firstChild)

    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      const rect = el.getBoundingClientRect()
      const grabDY = startY - rect.top // cursor offset from toolbar top (docked positioning)
      let mode: 'free' | 'docked' = docked ? 'docked' : 'free'
      // Free-float anchors (recomputed on undock so the drag stays smooth).
      let base: Rect = { left: rect.left - offset.x, top: rect.top - offset.y, width: rect.width, height: rect.height }
      let anchorX = startX
      let anchorY = startY
      let anchorOffset = { ...offset }
      grip?.setPointerCapture?.(e.pointerId)

      const onMove = (ev: PointerEvent) => {
        if (ev.clientX < SNAP && mode === 'free') {
          mode = 'docked'
          docked = true
          applyDocked(el)
        } else if (ev.clientX > UNSNAP && mode === 'docked') {
          mode = 'free'
          docked = false
          applyFree(el, offset)
          const r = el.getBoundingClientRect() // horizontal box again
          base = { left: r.left - offset.x, top: r.top - offset.y, width: r.width, height: r.height }
          anchorX = ev.clientX
          anchorY = ev.clientY
          anchorOffset = { ...offset }
        }

        if (mode === 'docked') {
          const h = el.getBoundingClientRect().height
          const maxTop = Math.max(MARGIN, win.innerHeight - h - MARGIN)
          dockTop = Math.min(Math.max(ev.clientY - grabDY, MARGIN), maxTop)
          el.style.top = `${dockTop}px`
        } else {
          const desired = { x: anchorOffset.x + (ev.clientX - anchorX), y: anchorOffset.y + (ev.clientY - anchorY) }
          offset = clampOffset(base, desired, { width: win.innerWidth, height: win.innerHeight }, MARGIN)
          applyFree(el, offset)
        }
      }
      const onUp = (ev: PointerEvent) => {
        win.removeEventListener('pointermove', onMove, true)
        win.removeEventListener('pointerup', onUp, true)
        grip?.releasePointerCapture?.(ev.pointerId)
        persist()
      }
      win.addEventListener('pointermove', onMove, true)
      win.addEventListener('pointerup', onUp, true)
    }

    grip.addEventListener('pointerdown', onPointerDown as EventListener)
    detachDrag = () => grip?.removeEventListener('pointerdown', onPointerDown as EventListener)
  }

  const ensure = () => {
    const el = root.querySelector('.App-toolbar') as HTMLElement | null
    if (el && !el.querySelector('.' + GRIP_CLASS)) attach(el)
  }

  const observer = new MutationObserver(ensure)
  observer.observe(root as Node, { childList: true, subtree: true })
  ensure()

  return {
    reset() {
      offset = { x: 0, y: 0 }
      docked = false
      if (island) applyFree(island, offset)
      persist()
    },
    cleanup() {
      observer.disconnect()
      detachDrag?.()
      grip?.remove()
      if (island) {
        island.classList.remove(VERTICAL_CLASS)
        island.style.transform = ''
        island.style.left = ''
        island.style.top = ''
      }
      grip = null
      island = null
    },
  }
}

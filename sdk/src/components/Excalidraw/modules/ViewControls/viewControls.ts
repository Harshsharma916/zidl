// Injects two view controls into the Excalidraw toolbar: a draw/interact mode
// switch (interact = the canvas is click-through so you can browse the host
// page with the drawings still overlaid) and an eye toggle to show/hide them.
//
// The switch shows both modes, a thumb under the current one, and leads the
// tools grid behind a divider.
//
// State is owned by the overlay: the buttons emit intent via the handlers and
// reflect state pushed back through setInteracting/setHidden (so pressing Esc,
// which flips the mode from outside, keeps them in sync). A MutationObserver
// (re)injects the controls and re-applies the latest state, since Excalidraw
// re-renders the toolbar.

import { icons } from '../../utils/lucideIcons'

const MODE_CLASS = 'zidl-mode-toggle'
const EYE_CLASS = 'zidl-eye-toggle'

export interface ViewControlHandlers {
  onToggleInteract: () => void
  onToggleVisible: () => void
}

export interface ViewControls {
  setInteracting(v: boolean): void
  setHidden(v: boolean): void
  cleanup(): void
}

export function enableViewControls(root: ParentNode, handlers: ViewControlHandlers): ViewControls {
  const doc = (root as unknown as { ownerDocument?: Document }).ownerDocument ?? document
  let modeBtn: HTMLElement | null = null
  let eyeBtn: HTMLButtonElement | null = null
  let divider: HTMLElement | null = null
  let interacting = false
  let hidden = false

  const renderMode = () => {
    if (!modeBtn) return
    // The thumb and highlight follow data-mode in chromeCss; the tooltip carries the action.
    modeBtn.dataset.mode = interacting ? 'interact' : 'draw'
    modeBtn.title = interacting
      ? 'Interacting — switch to drawing'
      : 'Drawing — switch to interact (browse the page)'
    modeBtn.setAttribute('aria-checked', String(interacting))
  }
  const renderEye = () => {
    if (!eyeBtn) return
    eyeBtn.innerHTML = hidden ? icons.eyeOff : icons.eye
    // Nothing on the canvas is live while browsing, so showing and hiding it is
    // not a choice to offer there — the mode button next to it is the way back.
    eyeBtn.disabled = interacting
    eyeBtn.title = interacting
      ? 'Switch to drawing to hide or show drawings'
      : hidden
        ? 'Show drawings'
        : 'Hide drawings'
    eyeBtn.setAttribute('aria-pressed', String(hidden))
  }

  const mkButton = (cls: string, label: string, onClick: () => void) => {
    const b = doc.createElement('button')
    b.setAttribute('type', 'button')
    b.className = cls
    b.setAttribute('aria-label', label)
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      onClick()
    })
    return b
  }

  const attach = (grid: HTMLElement) => {
    eyeBtn = mkButton(EYE_CLASS, 'Show or hide drawings', handlers.onToggleVisible)
    modeBtn = mkButton(MODE_CLASS, 'Interact mode', handlers.onToggleInteract)
    modeBtn.setAttribute('role', 'switch')
    modeBtn.innerHTML =
      '<span class="zidl-switch-thumb" aria-hidden="true"></span>' +
      `<span class="zidl-switch-opt" data-opt="draw" aria-hidden="true">${icons.brush}</span>` +
      `<span class="zidl-switch-opt" data-opt="interact" aria-hidden="true">${icons.mousePointerClick}</span>`
    divider = doc.createElement('div')
    divider.className = 'zidl-divider zidl-divider--mode'
    // Grid `order` in chromeCss owns the final arrangement.
    grid.append(modeBtn, divider, eyeBtn)
    renderMode()
    renderEye()
  }

  const ensure = () => {
    const island = root.querySelector('.App-toolbar') as HTMLElement | null
    if (!island || island.querySelector('.' + MODE_CLASS)) return
    const grid = (island.querySelector('.Stack_horizontal') as HTMLElement | null) ?? island
    attach(grid)
  }

  const observer = new MutationObserver(ensure)
  observer.observe(root as Node, { childList: true, subtree: true })
  ensure()

  return {
    setInteracting(v) {
      interacting = v
      renderMode()
      renderEye()
    },
    setHidden(v) {
      hidden = v
      renderEye()
    },
    cleanup() {
      observer.disconnect()
      modeBtn?.remove()
      eyeBtn?.remove()
      divider?.remove()
      modeBtn = null
      eyeBtn = null
      divider = null
    },
  }
}

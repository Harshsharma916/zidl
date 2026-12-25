import { describe, it, expect, beforeEach, vi } from 'vitest'
import { enableViewControls } from '../components/Excalidraw/modules/ViewControls/viewControls'

describe('enableViewControls', () => {
  let root: HTMLElement

  beforeEach(() => {
    document.body.innerHTML = ''
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  const addToolbar = () => {
    const island = document.createElement('div')
    island.className = 'Island App-toolbar'
    const grid = document.createElement('div')
    grid.className = 'Stack Stack_horizontal'
    island.appendChild(grid)
    root.appendChild(island)
    return island
  }
  const handlers = () => ({ onToggleInteract: vi.fn(), onToggleVisible: vi.fn() })

  it('injects the mode button, its divider and the eye into the tools grid', () => {
    const island = addToolbar()
    enableViewControls(root, handlers())
    expect(island.querySelector('.Stack_horizontal .zidl-mode-toggle')).toBeTruthy()
    expect(island.querySelector('.Stack_horizontal .zidl-divider--mode')).toBeTruthy()
    expect(island.querySelector('.Stack_horizontal .zidl-eye-toggle')).toBeTruthy()
  })

  it('renders a lucide svg icon in the eye button', () => {
    const island = addToolbar()
    enableViewControls(root, handlers())
    expect(island.querySelector('.zidl-eye-toggle svg')).toBeTruthy()
  })

  it('is a switch showing both modes, the current one named in the tooltip', () => {
    const island = addToolbar()
    const vc = enableViewControls(root, handlers())
    const btn = island.querySelector('.zidl-mode-toggle') as HTMLElement
    expect(btn.getAttribute('role')).toBe('switch')
    expect(btn.querySelector('[data-opt="draw"] svg')).toBeTruthy()
    expect(btn.querySelector('[data-opt="interact"] svg')).toBeTruthy()
    expect(btn.querySelector('.zidl-switch-thumb')).toBeTruthy()
    expect(btn.dataset.mode).toBe('draw')
    expect(btn.title).toMatch(/^Drawing/)
    vc.setInteracting(true)
    expect(btn.dataset.mode).toBe('interact')
    expect(btn.title).toMatch(/^Interacting/)
  })

  it('clicking the mode button calls onToggleInteract', () => {
    const island = addToolbar()
    const h = handlers()
    enableViewControls(root, h)
    ;(island.querySelector('.zidl-mode-toggle') as HTMLElement).click()
    expect(h.onToggleInteract).toHaveBeenCalledTimes(1)
  })

  it('clicking the eye button calls onToggleVisible', () => {
    const island = addToolbar()
    const h = handlers()
    enableViewControls(root, h)
    ;(island.querySelector('.zidl-eye-toggle') as HTMLElement).click()
    expect(h.onToggleVisible).toHaveBeenCalledTimes(1)
  })

  it('setInteracting reflects on the switch (aria-checked)', () => {
    const island = addToolbar()
    const vc = enableViewControls(root, handlers())
    const btn = island.querySelector('.zidl-mode-toggle') as HTMLElement
    expect(btn.getAttribute('aria-checked')).toBe('false')
    vc.setInteracting(true)
    expect(btn.getAttribute('aria-checked')).toBe('true')
  })

  it('disables the eye while interacting, and says why', () => {
    const island = addToolbar()
    const vc = enableViewControls(root, handlers())
    const eye = island.querySelector('.zidl-eye-toggle') as HTMLButtonElement
    expect(eye.disabled).toBe(false)
    vc.setInteracting(true)
    expect(eye.disabled).toBe(true)
    expect(eye.title).toMatch(/switch to drawing/i)
    vc.setInteracting(false)
    expect(eye.disabled).toBe(false)
    expect(eye.title).toBe('Hide drawings')
  })

  it('re-applies the disabled eye to a button injected later', async () => {
    const vc = enableViewControls(root, handlers())
    vc.setInteracting(true)
    const island = addToolbar()
    await new Promise((r) => setTimeout(r, 0))
    expect((island.querySelector('.zidl-eye-toggle') as HTMLButtonElement).disabled).toBe(true)
  })

  it('setHidden reflects on the eye button (aria-pressed)', () => {
    const island = addToolbar()
    const vc = enableViewControls(root, handlers())
    const btn = island.querySelector('.zidl-eye-toggle') as HTMLElement
    expect(btn.getAttribute('aria-pressed')).toBe('false')
    vc.setHidden(true)
    expect(btn.getAttribute('aria-pressed')).toBe('true')
  })

  it('applies pushed state to buttons injected later (observer + buffered state)', async () => {
    const vc = enableViewControls(root, handlers())
    vc.setInteracting(true)
    const island = addToolbar()
    await new Promise((r) => setTimeout(r, 0))
    const btn = island.querySelector('.zidl-mode-toggle') as HTMLElement
    expect(btn.getAttribute('aria-checked')).toBe('true')
  })

  it('cleanup removes both buttons', () => {
    const island = addToolbar()
    const vc = enableViewControls(root, handlers())
    vc.cleanup()
    expect(island.querySelector('.zidl-mode-toggle')).toBeFalsy()
    expect(island.querySelector('.zidl-eye-toggle')).toBeFalsy()
    expect(island.querySelector('.zidl-divider--mode')).toBeFalsy()
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { enablePinBugTool } from '../components/Excalidraw/modules/PinBugTool/pinBugTool'

describe('enablePinBugTool', () => {
  let root: HTMLElement

  beforeEach(() => {
    document.body.innerHTML = ''
    root = document.createElement('div')
    document.body.appendChild(root)
  })

  // Mirror the real toolbar: a `.Stack_horizontal` tools grid inside the Island.
  const addToolbar = () => {
    const island = document.createElement('div')
    island.className = 'Island App-toolbar'
    const grid = document.createElement('div')
    grid.className = 'Stack Stack_horizontal'
    island.appendChild(grid)
    root.appendChild(island)
    return island
  }

  it('injects a pin-bug button into the toolbar', () => {
    const island = addToolbar()
    enablePinBugTool(root, vi.fn())
    const btn = island.querySelector('.zidl-pin-tool')
    expect(btn).toBeTruthy()
    expect(btn?.getAttribute('aria-label')).toBe('Pin bug')
  })

  it('places the button inside the tools grid so it sits inline with the tools', () => {
    const island = addToolbar()
    enablePinBugTool(root, vi.fn())
    expect(island.querySelector('.Stack_horizontal .zidl-pin-tool')).toBeTruthy()
  })

  it('renders a lucide svg icon in the button', () => {
    const island = addToolbar()
    enablePinBugTool(root, vi.fn())
    expect(island.querySelector('.zidl-pin-tool svg')).toBeTruthy()
  })

  it('calls onPinBug when the button is clicked', () => {
    const island = addToolbar()
    const onPinBug = vi.fn()
    enablePinBugTool(root, onPinBug)
    ;(island.querySelector('.zidl-pin-tool') as HTMLElement).click()
    expect(onPinBug).toHaveBeenCalledTimes(1)
  })

  it('injects the button even when the toolbar appears after enabling (observer)', async () => {
    enablePinBugTool(root, vi.fn())
    const island = addToolbar()
    await new Promise((r) => setTimeout(r, 0))
    expect(island.querySelector('.zidl-pin-tool')).toBeTruthy()
  })

  it('setPin toggles the button aria-pressed state', () => {
    const island = addToolbar()
    const controls = enablePinBugTool(root, vi.fn())
    const btn = island.querySelector('.zidl-pin-tool') as HTMLElement
    controls.setPin(true)
    expect(btn.getAttribute('aria-pressed')).toBe('true')
    controls.setPin(false)
    expect(btn.getAttribute('aria-pressed')).toBe('false')
  })

  it('cleanup removes the button', () => {
    const island = addToolbar()
    const controls = enablePinBugTool(root, vi.fn())
    expect(island.querySelector('.zidl-pin-tool')).toBeTruthy()
    controls.cleanup()
    expect(island.querySelector('.zidl-pin-tool')).toBeFalsy()
  })
})

describe('enablePinBugTool locking', () => {
  function toolbar(): HTMLElement {
    const root = document.createElement('div')
    const island = document.createElement('div')
    island.className = 'App-toolbar'
    const stack = document.createElement('div')
    stack.className = 'Stack_horizontal'
    island.appendChild(stack)
    root.appendChild(island)
    document.body.appendChild(root)
    return root
  }

  it('injects a disabled button with the hint when locked, and suppresses clicks', () => {
    const root = toolbar()
    const onPin = vi.fn()
    const ctl = enablePinBugTool(root, onPin, { locked: true, hint: 'Pin bug needs Builder' })
    const btn = root.querySelector('.zidl-pin-tool') as HTMLButtonElement
    expect(btn).toBeTruthy()
    expect(btn.disabled).toBe(true)
    expect(btn.title).toBe('Pin bug needs Builder')
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onPin).not.toHaveBeenCalled()
    ctl.cleanup()
  })

  it('setLocked(false) re-enables and lets clicks through', () => {
    const root = toolbar()
    const onPin = vi.fn()
    const ctl = enablePinBugTool(root, onPin, { locked: true, hint: 'x' })
    ctl.setLocked(false, '')
    const btn = root.querySelector('.zidl-pin-tool') as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onPin).toHaveBeenCalledTimes(1)
    ctl.cleanup()
  })
})

describe('enableScreenshotTool', () => {
  it('sits after Comment and calls back on click', async () => {
    const { enableCommentTool, enableScreenshotTool } = await import('../components/Excalidraw/modules/PinBugTool/pinBugTool')
    document.body.innerHTML = ''
    const root = document.createElement('div')
    document.body.appendChild(root)
    const island = document.createElement('div')
    island.className = 'Island App-toolbar'
    const grid = document.createElement('div')
    grid.className = 'Stack Stack_horizontal'
    grid.appendChild(document.createElement('button'))
    island.appendChild(grid)
    root.appendChild(island)

    enablePinBugTool(root, vi.fn())
    enableCommentTool(root, vi.fn())
    const onShot = vi.fn()
    enableScreenshotTool(root, onShot)

    const order = [...grid.children].map((c) => c.getAttribute('aria-label'))
    expect(order.slice(0, 3)).toEqual(['Pin bug', 'Comment', 'Screenshot'])
    ;(grid.querySelector('.zidl-screenshot-tool') as HTMLButtonElement).click()
    expect(onShot).toHaveBeenCalledTimes(1)
  })
})

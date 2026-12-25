import { describe, it, expect, beforeEach, vi } from 'vitest'
import { enableToolGroups } from '../components/Excalidraw/modules/ToolGroups/toolGroups'

describe('enableToolGroups', () => {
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
  const handlers = () => ({ onSelectTool: vi.fn() })
  const group = (island: HTMLElement, key: string) =>
    island.querySelector(`.zidl-tool-group[data-group="${key}"]`) as HTMLElement
  const trigger = (island: HTMLElement, key: string) =>
    group(island, key).querySelector('.zidl-group-trigger') as HTMLElement
  const item = (island: HTMLElement, key: string, tool: string) =>
    group(island, key).querySelector(`.zidl-group-item[data-tool="${tool}"]`) as HTMLElement

  const DRAW = ['selection', 'freedraw', 'text', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line']
  const menu = (island: HTMLElement) =>
    group(island, 'draw').querySelector('.zidl-group-menu') as HTMLElement

  it('injects one Draw group holding every drawing tool, icon-only', () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    const items = [...group(island, 'draw').querySelectorAll('.zidl-group-item')] as HTMLElement[]
    expect(items.map((i) => i.dataset.tool)).toEqual(DRAW)
    expect(items[1].getAttribute('aria-label')).toBe('Pencil')
    expect(items[1].title).toBe('Pencil — P')
    expect(items[1].textContent).toBe('')
  })

  it('lands the group inside the tools grid', () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    expect(island.querySelectorAll('.Stack_horizontal > .zidl-tool-group')).toHaveLength(1)
  })

  it('shows the set icon until a tool is picked', () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    expect(trigger(island, 'draw').title).toBe('Draw')
    expect(trigger(island, 'draw').getAttribute('aria-pressed')).toBe('false')
  })

  it('the strip starts closed and the trigger toggles it', () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    expect(menu(island).hidden).toBe(true)
    trigger(island, 'draw').click()
    expect(menu(island).hidden).toBe(false)
    expect(trigger(island, 'draw').getAttribute('aria-expanded')).toBe('true')
    trigger(island, 'draw').click()
    expect(menu(island).hidden).toBe(true)
  })

  it('picking a tool selects it, closes the strip, and shows it on the trigger', () => {
    const island = addToolbar()
    const h = handlers()
    enableToolGroups(root, h)
    trigger(island, 'draw').click()
    item(island, 'draw', 'ellipse').click()
    expect(h.onSelectTool).toHaveBeenCalledWith('ellipse')
    expect(menu(island).hidden).toBe(true)
    expect(trigger(island, 'draw').getAttribute('aria-pressed')).toBe('true')
    expect(trigger(island, 'draw').title).toContain('Ellipse')
  })

  it('a pointer press outside, or Escape, closes an open strip', () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    trigger(island, 'draw').click()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(menu(island).hidden).toBe(true)
    trigger(island, 'draw').click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menu(island).hidden).toBe(true)
  })

  it('setActiveTool reflects a shortcut-picked tool, and clears on none', () => {
    const island = addToolbar()
    const tg = enableToolGroups(root, handlers())
    tg.setActiveTool('freedraw')
    expect(trigger(island, 'draw').getAttribute('aria-pressed')).toBe('true')
    expect(trigger(island, 'draw').title).toContain('Pencil')
    expect(item(island, 'draw', 'freedraw').getAttribute('aria-checked')).toBe('true')
    tg.setActiveTool(null)
    expect(trigger(island, 'draw').getAttribute('aria-pressed')).toBe('false')
  })

  it('re-injects into a toolbar that Excalidraw re-rendered, keeping the pick', async () => {
    const island = addToolbar()
    enableToolGroups(root, handlers())
    trigger(island, 'draw').click()
    item(island, 'draw', 'diamond').click()
    island.remove()
    const next = addToolbar()
    await new Promise((r) => setTimeout(r, 0))
    expect(trigger(next, 'draw').title).toContain('Diamond')
  })

  it('cleanup removes the group', () => {
    const island = addToolbar()
    const tg = enableToolGroups(root, handlers())
    tg.cleanup()
    expect(island.querySelectorAll('.zidl-tool-group')).toHaveLength(0)
  })
})

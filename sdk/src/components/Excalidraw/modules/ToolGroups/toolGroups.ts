// One "Draw" button that expands an inline strip of every Excalidraw drawing
// tool, replacing the native buttons, which `chromeCss` hides rather than
// removes so their keyboard shortcuts survive. The strip runs the way the
// toolbar does: sideways, or downward once docked. Selection goes through the
// mount API; the active tool comes back in via `setActiveTool`.
// A MutationObserver re-attaches the group when Excalidraw re-renders.

import { icons } from '../../utils/lucideIcons'

const GROUP_CLASS = 'zidl-tool-group'
const TRIGGER_CLASS = 'zidl-group-trigger'
const MENU_CLASS = 'zidl-group-menu'
const ITEM_CLASS = 'zidl-group-item'

export interface ToolGroupDef {
  key: string
  label: string
  /** Shown on the trigger until a tool from the group is picked. */
  icon: string
  tools: { type: string; label: string; icon: string; shortcut: string }[]
}

// Strip order.
export const TOOL_GROUPS: ToolGroupDef[] = [
  {
    key: 'draw',
    label: 'Draw',
    icon: icons.shapes,
    tools: [
      { type: 'selection', label: 'Select', icon: icons.mousePointer, shortcut: 'V' },
      { type: 'freedraw', label: 'Pencil', icon: icons.pencil, shortcut: 'P' },
      { type: 'text', label: 'Text', icon: icons.type, shortcut: 'T' },
      { type: 'rectangle', label: 'Rectangle', icon: icons.square, shortcut: 'R' },
      { type: 'diamond', label: 'Diamond', icon: icons.diamond, shortcut: 'D' },
      { type: 'ellipse', label: 'Ellipse', icon: icons.circle, shortcut: 'O' },
      { type: 'arrow', label: 'Arrow', icon: icons.arrowUpRight, shortcut: 'A' },
      { type: 'line', label: 'Line', icon: icons.line, shortcut: 'L' },
    ],
  },
]

export interface ToolGroupHandlers {
  onSelectTool: (tool: string) => void
}

export interface ToolGroups {
  /** Reflect the tool Excalidraw actually has active. */
  setActiveTool(tool: string | null): void
  cleanup(): void
}

interface Mounted {
  def: ToolGroupDef
  root: HTMLElement
  trigger: HTMLButtonElement
  icon: HTMLElement
  menu: HTMLElement
  items: Map<string, HTMLButtonElement>
  /** Last tool picked from this group — what the trigger shows. */
  current: string | null
}

export function enableToolGroups(root: ParentNode, handlers: ToolGroupHandlers): ToolGroups {
  const doc = (root as unknown as { ownerDocument?: Document }).ownerDocument ?? document
  let groups: Mounted[] = []
  // Survives re-injection, so a re-rendered toolbar keeps each group's pick.
  const chosen = new Map<string, string>()
  let activeTool: string | null = null
  let openKey: string | null = null

  const render = () => {
    for (const g of groups) {
      const tool = g.def.tools.find((t) => t.type === g.current)
      g.icon.innerHTML = tool?.icon ?? g.def.icon
      const selected = activeTool != null && g.def.tools.some((t) => t.type === activeTool)
      g.trigger.setAttribute('aria-pressed', String(selected))
      g.trigger.setAttribute('aria-expanded', String(openKey === g.def.key))
      g.trigger.title = tool ? `${g.def.label} — ${tool.label}` : g.def.label
      g.menu.hidden = openKey !== g.def.key
      for (const [type, item] of g.items) {
        item.setAttribute('aria-checked', String(type === activeTool))
      }
    }
  }

  const setOpen = (key: string | null) => {
    openKey = key
    render()
  }

  const pick = (g: Mounted, tool: string) => {
    g.current = tool
    chosen.set(g.def.key, tool)
    activeTool = tool
    setOpen(null)
    handlers.onSelectTool(tool)
  }

  const build = (def: ToolGroupDef): Mounted => {
    const wrap = doc.createElement('div')
    wrap.className = GROUP_CLASS
    wrap.dataset.group = def.key

    const trigger = doc.createElement('button')
    trigger.type = 'button'
    trigger.className = TRIGGER_CLASS
    trigger.setAttribute('aria-label', def.label)
    trigger.setAttribute('aria-haspopup', 'true')
    const icon = doc.createElement('span')
    icon.className = 'zidl-group-icon'
    const caret = doc.createElement('span')
    caret.className = 'zidl-group-caret'
    caret.innerHTML = icons.chevronRight
    trigger.append(icon, caret)

    const menu = doc.createElement('div')
    menu.className = MENU_CLASS
    menu.setAttribute('role', 'menu')
    menu.hidden = true

    const items = new Map<string, HTMLButtonElement>()
    const g: Mounted = {
      def,
      root: wrap,
      trigger,
      icon,
      menu,
      items,
      current: chosen.get(def.key) ?? null,
    }

    for (const tool of def.tools) {
      const item = doc.createElement('button')
      item.type = 'button'
      item.className = ITEM_CLASS
      item.dataset.tool = tool.type
      item.setAttribute('role', 'menuitemradio')
      item.setAttribute('aria-label', tool.label)
      item.title = `${tool.label} — ${tool.shortcut}`
      item.innerHTML = `<span class="zidl-item-icon">${tool.icon}</span>`
      item.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        pick(g, tool.type)
      })
      items.set(tool.type, item)
      menu.appendChild(item)
    }

    trigger.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      setOpen(openKey === def.key ? null : def.key)
    })

    wrap.append(trigger, menu)
    return g
  }

  const attach = (grid: HTMLElement) => {
    groups = TOOL_GROUPS.map(build)
    for (const g of groups) grid.appendChild(g.root)
    render()
  }

  const ensure = () => {
    const island = root.querySelector('.App-toolbar') as HTMLElement | null
    if (!island || island.querySelector('.' + GROUP_CLASS)) return
    const grid = (island.querySelector('.Stack_horizontal') as HTMLElement | null) ?? island
    openKey = null
    attach(grid)
  }

  // Close on an outside press — including on the host page, hence the document
  // listener and the composed path.
  const onDocPointerDown = (e: Event) => {
    if (openKey == null) return
    const path = (e as PointerEvent).composedPath?.() ?? []
    if (groups.some((g) => g.root === e.target || path.includes(g.root))) return
    setOpen(null)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && openKey != null) setOpen(null)
  }
  doc.addEventListener('pointerdown', onDocPointerDown, true)
  doc.addEventListener('keydown', onKeyDown, true)

  const observer = new MutationObserver(ensure)
  observer.observe(root as Node, { childList: true, subtree: true })
  ensure()

  return {
    setActiveTool(tool) {
      activeTool = tool
      // A tool reached by shortcut belongs to its group too — show it there.
      for (const g of groups) {
        if (tool && g.def.tools.some((t) => t.type === tool)) {
          g.current = tool
          chosen.set(g.def.key, tool)
        }
      }
      render()
    },
    cleanup() {
      observer.disconnect()
      doc.removeEventListener('pointerdown', onDocPointerDown, true)
      doc.removeEventListener('keydown', onKeyDown, true)
      for (const g of groups) g.root.remove()
      groups = []
    },
  }
}

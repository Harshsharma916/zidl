import { describe, it, expect } from 'vitest'
import type { Drawing } from '../session'
import { createSession, createTask, createNote } from '../session'
import { generateSummary, summaryToMarkdown } from '../summary'

function fixture() {
  const s = createSession({ target: 'http://localhost:3000', targetKind: 'localhost' })
  const t1 = createTask({ route: '/checkout', title: 'Dead button', severity: 'high' })
  t1.pin = {
    locator: 'button.buy', locatorMethod: 'css', xNorm: 0.5, yNorm: 0.5,
    captureW: 1200, captureH: 800, detectedFile: 'src/Checkout.tsx', detectedLine: 42,
    cursorUrl: 'cursor://file//src/Checkout.tsx:42',
  }
  const t2 = createTask({ route: '/checkout', title: 'Crash on submit', severity: 'critical', status: 'fixed' })
  const t3 = createTask({ route: '/login', title: 'Label typo', severity: 'low' })
  s.tasks.push(t1, t2, t3)
  s.notes.push(createNote({ scope: 'route', route: '/login', text: 'spacing looks off' }))
  return s
}

function drawing(over: Partial<Drawing> & Pick<Drawing, 'id' | 'route'>): Drawing {
  return { scene: { elements: [] }, captureW: 1200, captureH: 800, ...over }
}

describe('generateSummary', () => {
  it('aggregates counts by route, severity and status', () => {
    const sum = generateSummary(fixture())
    expect(sum.totalTasks).toBe(3)
    expect(sum.openTasks).toBe(2)
    expect(sum.fixedTasks).toBe(1)
    expect(sum.routes.map((r) => r.route)).toEqual(['/checkout', '/login'])
    const checkout = sum.routes.find((r) => r.route === '/checkout')!
    expect(checkout.tasks).toHaveLength(2)
    expect(checkout.openCount).toBe(1)
    expect(checkout.fixedCount).toBe(1)
    expect(checkout.bySeverity.high).toBe(1)
    expect(checkout.bySeverity.critical).toBe(1)
  })

  it('collects deduped source links', () => {
    const sum = generateSummary(fixture())
    expect(sum.sourceLinks).toEqual([
      { file: 'src/Checkout.tsx', line: 42, cursorUrl: 'cursor://file//src/Checkout.tsx:42' },
    ])
  })

  it('counts drawings per route, and keeps routes that only have drawings', () => {
    const s = fixture()
    s.drawings.push(
      drawing({ id: 'd1', route: '/checkout' }),
      drawing({ id: 'd2', route: '/checkout', viewContext: 'modal:pay' }),
      drawing({ id: 'd3', route: '/settings' }),
    )
    const sum = generateSummary(s)
    expect(sum.totalDrawings).toBe(3)
    // Drawing-only routes sort after the ones that carry tasks.
    expect(sum.routes.map((r) => r.route)).toEqual(['/checkout', '/login', '/settings'])
    expect(sum.routes.find((r) => r.route === '/checkout')!.drawingCount).toBe(2)
    expect(sum.routes.find((r) => r.route === '/login')!.drawingCount).toBe(0)
    const settings = sum.routes.find((r) => r.route === '/settings')!
    expect(settings.tasks).toEqual([])
    expect(settings.drawingCount).toBe(1)
  })

  it('ignores tombstoned drawings', () => {
    const s = fixture()
    s.drawings.push(drawing({ id: 'd1', route: '/checkout', deletedAt: 5 }))
    const sum = generateSummary(s)
    expect(sum.totalDrawings).toBe(0)
    expect(sum.routes.find((r) => r.route === '/checkout')!.drawingCount).toBe(0)
  })

  it('names the summary after the project it is filed under', () => {
    const sum = generateSummary(fixture(), 'Shop')
    expect(sum.title).toBe('Shop')
    expect(summaryToMarkdown(sum)).toContain('# Shop')
  })

  it('falls back to the target host when no project names it', () => {
    // `session.title` is vestigial — sharing named a session, projects replaced
    // it — so a summary must never be headed "Untitled session" again.
    const s = fixture()
    s.title = 'Untitled session'
    for (const name of [undefined, '', '   ']) {
      expect(generateSummary(s, name).title).toBe('localhost:3000')
    }
  })

  it('renders markdown with the title and task titles', () => {
    const md = summaryToMarkdown(generateSummary(fixture(), 'Shop'))
    expect(md).toContain('# Shop')
    expect(md).toContain('/checkout')
    expect(md).toContain('Dead button')
    expect(md).toContain('Label typo')
  })

  it('reports drawings in markdown, including on routes with no tasks', () => {
    const s = fixture()
    s.drawings.push(
      drawing({ id: 'd1', route: '/checkout' }),
      drawing({ id: 'd2', route: '/settings' }),
    )
    const md = summaryToMarkdown(generateSummary(s))
    expect(md).toContain('**Drawings:** 2')
    expect(md).toContain('## /checkout — 2 task(s), 1 open, 1 drawing')
    expect(md).toContain('## /settings — 1 drawing')
    expect(md).toContain('- 1 drawing, no tasks filed')
  })

  it('shortens source paths in markdown the way the panel shows them', () => {
    const s = fixture()
    s.tasks[0].pin!.detectedFile = '/Users/dev/code/shop-frontend/src/components/Lab/CustomInput.jsx'
    const md = summaryToMarkdown(generateSummary(s))
    expect(md).toContain('`shop-frontend/src/components/Lab/CustomInput.jsx:42`')
    expect(md).not.toContain('/Users/dev')
  })
})

import { describe, it, expect, vi, afterEach } from 'vitest'
import { buildTaskContext, MAX_ELEMENT_HTML } from '@/agent/context'
import { installConsoleCollector } from '@/agent/consoleCollector'
import { createTask } from '@common/session'
import type { Pin } from '@common/session'

const pin = (over: Partial<Pin> = {}): Pin => ({
  locator: 'button:has-text("Buy")',
  locatorMethod: 'css',
  cssPath: '#buy',
  xNorm: 0.5,
  yNorm: 0.5,
  captureW: 1280,
  captureH: 720,
  componentName: 'BuyButton',
  detectedFile: '/Users/ann/code/shop/src/Cart.tsx',
  detectedLine: 42,
  columnNumber: 7,
  ...over,
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('buildTaskContext', () => {
  it('carries the task, its pin, steps and comments', () => {
    const task = createTask({ route: '/cart', title: 'Buy button broken', description: 'nothing happens' })
    task.pin = pin()
    task.steps = [{ id: 's1', t: 1, tabId: 'tab1', kind: 'click', label: 'Clicked Buy now', url: 'http://x/', route: '/cart', viewContext: '' }]
    task.comments = [{ id: 'c1', text: 'still broken', authorName: 'Ada', createdAt: 1 }]

    const context = JSON.parse(buildTaskContext({ task, pin: task.pin, route: '/cart' }, document, []))
    expect(context).toMatchObject({
      title: 'Buy button broken',
      description: 'nothing happens',
      route: '/cart',
      pin: { file: '/Users/ann/code/shop/src/Cart.tsx', line: 42, column: 7, component: 'BuyButton' },
      steps: ['Clicked Buy now'],
      comments: [{ author: 'Ada', text: 'still broken' }],
    })
  })

  it('includes the pinned element markup, trimmed', () => {
    document.body.innerHTML = `<button id="buy">${'x'.repeat(MAX_ELEMENT_HTML)}</button>`
    const context = JSON.parse(buildTaskContext({ pin: pin(), route: '/cart' }, document, []))
    expect(context.elementHtml.length).toBe(MAX_ELEMENT_HTML)
    expect(context.elementHtml.startsWith('<button id="buy">')).toBe(true)
  })

  it('survives a pin whose element is gone or whose selector is invalid', () => {
    expect(JSON.parse(buildTaskContext({ pin: pin(), route: '/cart' }, document, [])).elementHtml).toBeUndefined()
    expect(JSON.parse(buildTaskContext({ pin: pin({ cssPath: '####' }), route: '/x' }, document, [])).elementHtml).toBeUndefined()
  })

  it('carries the route the tester is on now beside the one the task was filed on', () => {
    const task = createTask({ route: '/cart', title: 'T' })
    const context = JSON.parse(buildTaskContext({ task, route: '/cart', currentRoute: '/checkout' }, document))
    expect(context).toMatchObject({ route: '/cart', currentRoute: '/checkout' })
  })

  it('passes the console errors through', () => {
    const context = JSON.parse(buildTaskContext({ route: '/x' }, document, ['TypeError: x is not a function']))
    expect(context.consoleErrors).toEqual(['TypeError: x is not a function'])
  })
})

describe('installConsoleCollector', () => {
  it('collects console errors, page errors and rejections, newest last', () => {
    const collector = installConsoleCollector(window, 20)
    console.error('boom', { a: 1 })
    window.dispatchEvent(new ErrorEvent('error', { message: 'script blew up' }))
    window.dispatchEvent(new Event('unhandledrejection'))
    const recent = collector.recent()
    expect(recent[0]).toContain('boom')
    expect(recent[1]).toContain('script blew up')
    collector.uninstall()
  })

  it('keeps only the most recent entries', () => {
    const collector = installConsoleCollector(window, 3)
    for (const n of [1, 2, 3, 4]) console.error(`error ${n}`)
    expect(collector.recent()).toEqual(['error 2', 'error 3', 'error 4'])
    collector.uninstall()
  })

  it('ignores the SDK own logs and restores console on uninstall', () => {
    const original = console.error
    const collector = installConsoleCollector(window, 20)
    console.error('[zidl] drawing save failed')
    expect(collector.recent()).toEqual([])
    collector.uninstall()
    expect(console.error).toBe(original)
  })

  it('overlapping collectors: uninstalling the first does not break the second', () => {
    const original = console.error
    const collectorA = installConsoleCollector(window, 20)
    const collectorB = installConsoleCollector(window, 20)
    collectorA.uninstall()
    console.error('after A uninstall')
    expect(collectorB.recent()).toContain('after A uninstall')
  })

  it('double uninstall does not throw and does not alter console.error', () => {
    const original = console.error
    const collector = installConsoleCollector(window, 20)
    collector.uninstall()
    const afterFirstUninstall = console.error
    expect(() => collector.uninstall()).not.toThrow()
    expect(console.error).toBe(afterFirstUninstall)
  })
})

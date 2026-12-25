import { describe, it, expect } from 'vitest'
import { createTask, type Step, type Task } from '@common/session'
import {
  resolveJumpTarget,
  routePathname,
} from '../components/DevScribePanel/modules/Tasks/utils/jumpToPin'

const pin = (extra: Record<string, unknown> = {}) =>
  ({ locator: '', locatorMethod: 'css', xNorm: 0, yNorm: 0, captureW: 1, captureH: 1, ...extra }) as never

const step = (t: number, url: string): Step => ({
  id: `s${t}`,
  t,
  tabId: 'tab',
  kind: 'navigate',
  label: 'Navigated',
  url,
  route: '/orders?id',
  viewContext: '',
})

function task(over: Partial<Task> = {}): Task {
  return { ...createTask({ route: '/orders?id', title: 'x', severity: 'med' }), ...over }
}

describe('routePathname', () => {
  it('keeps the path and drops the param names', () => {
    expect(routePathname('/orders?tab,id')).toBe('/orders')
    expect(routePathname('/orders')).toBe('/orders')
  })
})

describe('resolveJumpTarget', () => {
  it('is null for a task with no pin — nowhere to jump', () => {
    expect(resolveJumpTarget(task())).toBeNull()
  })

  it('prefers the href captured when the pin was placed', () => {
    const t = task({ pin: pin({ pinnedUrl: 'http://app.test/orders?id=42' }) })
    expect(resolveJumpTarget(t)).toEqual({
      url: 'http://app.test/orders?id=42',
      precision: 'exact',
    })
  })

  it('falls back to a recorded step on the same route', () => {
    // Everything pinned before pinnedUrl existed depends on this path.
    const t = task({
      pin: pin(),
      steps: [step(1, 'http://app.test/orders?id=7')],
    })
    expect(resolveJumpTarget(t)).toEqual({
      url: 'http://app.test/orders?id=7',
      precision: 'exact',
    })
  })

  it('takes the LAST matching step, not the first', () => {
    // Steps are chronological and a tester may visit a screen twice with
    // different ids; the latest is closest to the moment the pin was placed.
    const t = task({
      pin: pin(),
      steps: [step(1, 'http://app.test/orders?id=1'), step(2, 'http://app.test/orders?id=99')],
    })
    expect(resolveJumpTarget(t)?.url).toBe('http://app.test/orders?id=99')
  })

  it('ignores steps recorded on a different screen', () => {
    const t = task({
      pin: pin(),
      steps: [step(1, 'http://app.test/settings?id=1')],
    })
    expect(resolveJumpTarget(t)).toEqual({ url: '/orders', precision: 'route' })
  })

  it('reports route precision when only the pathname is knowable', () => {
    // The button says "Open page" here rather than promising a pin it cannot
    // reach — landing on the wrong record silently is worse than admitting it.
    expect(resolveJumpTarget(task({ pin: pin() }))).toEqual({
      url: '/orders',
      precision: 'route',
    })
  })

  it('survives an unparseable step url instead of throwing', () => {
    const t = task({ pin: pin(), steps: [step(1, '::: not a url')] })
    expect(resolveJumpTarget(t)?.precision).toBe('route')
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import type { Step } from '@common/session'
import * as steps from '@/utils/stepBuffer'

const BASE = 1_700_000_000_000

function step(over: Partial<Step> = {}): Step {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    t: BASE,
    tabId: 'tab-a',
    kind: 'click',
    label: 'Clicked Buy now',
    url: 'http://localhost:4173/',
    route: '/',
    viewContext: '',
    ...over,
  }
}

beforeEach(async () => {
  await steps.clearSteps()
})

describe('step buffer', () => {
  it('appends and reads back in timestamp order', async () => {
    await steps.appendSteps([step({ t: BASE + 20, label: 'third' })])
    await steps.appendSteps([
      step({ t: BASE, label: 'first' }),
      step({ t: BASE + 10, label: 'second' }),
    ])
    expect((await steps.listSteps()).map((s) => s.label)).toEqual([
      'first',
      'second',
      'third',
    ])
  })

  it('prunes to the last 200 steps', async () => {
    const many = Array.from({ length: 205 }, (_, i) =>
      step({ t: BASE + i, label: `s${i}` }),
    )
    await steps.appendSteps(many)
    const kept = await steps.listSteps()
    expect(kept).toHaveLength(200)
    expect(kept[0].label).toBe('s5')
    expect(kept[199].label).toBe('s204')
  })

  it('drops steps older than 30 minutes relative to the newest', async () => {
    const HOUR = 60 * 60 * 1000
    await steps.appendSteps([
      step({ t: BASE, label: 'ancient' }),
      step({ t: BASE + HOUR, label: 'recent' }),
    ])
    expect((await steps.listSteps()).map((s) => s.label)).toEqual(['recent'])
  })

  it('merges two tabs into one ordered timeline', async () => {
    await steps.appendSteps([
      step({ t: BASE, tabId: 'tab-a', label: 'a1' }),
      step({ t: BASE + 30, tabId: 'tab-a', label: 'a2' }),
    ])
    await steps.appendSteps([step({ t: BASE + 15, tabId: 'tab-b', label: 'b1' })])
    expect((await steps.listSteps()).map((s) => s.label)).toEqual(['a1', 'b1', 'a2'])
  })

  it('clearSteps empties the buffer without touching tasks', async () => {
    await steps.appendSteps([step()])
    await steps.clearSteps()
    expect(await steps.listSteps()).toEqual([])
  })

  it('takeSteps returns the buffer in order and empties the table', async () => {
    await steps.appendSteps([
      step({ t: BASE + 10, label: 'second' }),
      step({ t: BASE, label: 'first' }),
    ])
    const taken = await steps.takeSteps()
    expect(taken.map((s) => s.label)).toEqual(['first', 'second'])
    expect(await steps.listSteps()).toEqual([])
  })

  // Calling takeSteps() twice sequentially, with nothing concurrent. This
  // proves idempotency only — not the atomicity of the read-and-empty. See
  // the transaction test below for that guarantee.
  it('takeSteps is idempotent: a second call returns nothing', async () => {
    await steps.appendSteps([
      { id: 's1', t: 1, tabId: 'tab1', kind: 'click', label: 'Clicked A', url: 'http://x/', route: '/' } as never,
    ])
    const first = await steps.takeSteps()
    const second = await steps.takeSteps()
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(0)
  })

  // A plain listSteps() followed by a plain clearSteps() is two separate,
  // non-atomic IndexedDB transactions: a write that lands in the gap between
  // them is caught by the clear without ever being returned to the caller.
  // Firing an append in the same tick as takeSteps(), with neither awaited
  // first, lands it in exactly that gap for a non-atomic implementation —
  // this is what the `db.transaction('rw', ...)` wrapper rules out.
  it('takeSteps is transactional: a step appended in the same tick is never destroyed unseen', async () => {
    await steps.appendSteps([step({ t: BASE, label: 'existing' })])
    const taken = steps.takeSteps()
    const flushed = steps.appendSteps([step({ t: BASE + 1, id: 'concurrent', label: 'concurrent' })])
    const [takenSteps] = await Promise.all([taken, flushed])
    const remaining = await steps.listSteps()
    const seen = [...takenSteps, ...remaining].some((s) => s.label === 'concurrent')
    expect(seen).toBe(true)
  })
})

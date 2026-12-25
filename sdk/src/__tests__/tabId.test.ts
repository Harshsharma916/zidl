import { describe, it, expect, beforeEach } from 'vitest'
import { getTabId } from '../components/DevScribePanel/modules/Recorder/utils/tabId'

beforeEach(() => {
  sessionStorage.clear()
})

describe('getTabId', () => {
  it('creates an id on first read and reuses it after', () => {
    const first = getTabId(window)
    expect(first).toBeTruthy()
    expect(getTabId(window)).toBe(first)
  })

  it('persists the id in sessionStorage so a reload keeps the same tab', () => {
    const id = getTabId(window)
    expect(sessionStorage.getItem('zidl.tabId')).toBe(id)
  })

  it('falls back to a stable in-memory id when storage throws', () => {
    const win = {
      get sessionStorage(): Storage {
        throw new Error('blocked')
      },
    } as unknown as Window
    const first = getTabId(win)
    expect(first).toBeTruthy()
    expect(getTabId(win)).toBe(first)
  })
})

import { newId } from '@common/id'

// A per-tab identity, so one step timeline can span tabs and still be grouped
// ("Tab 1", "Tab 2"). sessionStorage is exactly the right scope: unique per tab,
// and preserved across reloads of that tab.
const KEY = 'zidl.tabId'

// Storage can throw in sandboxed hosts. One process-wide fallback id keeps the
// recorder working (all steps then read as a single tab) rather than minting a
// new id per call, which would shred the grouping.
let fallback: string | null = null

export function getTabId(win: Window = window): string {
  try {
    const existing = win.sessionStorage.getItem(KEY)
    if (existing) return existing
    const id = newId()
    win.sessionStorage.setItem(KEY, id)
    return id
  } catch {
    fallback ??= newId()
    return fallback
  }
}

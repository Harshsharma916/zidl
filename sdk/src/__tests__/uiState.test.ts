import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readUiState, writeUiState, DEFAULT_UI_STATE } from '../utils/uiState'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('chat draft', () => {
  it('remembers an unsent chat draft', () => {
    writeUiState({ chatDraft: { threadId: 't1', text: 'half a thought' } })
    expect(readUiState().chatDraft).toEqual({ threadId: 't1', text: 'half a thought' })
  })

  it('defaults to no draft, and discards a malformed one', () => {
    expect(readUiState().chatDraft).toBeNull()
    writeSlice('ui', { chatDraft: { threadId: 5, text: 'x' } })
    expect(readUiState().chatDraft).toBeNull()
  })
})

describe('chat threads', () => {
  it('keeps chatThreads, dropping non-string entries', () => {
    expect(readUiState().chatThreads).toEqual({})
    writeSlice('ui', { chatThreads: { p1: '_chat_x', p2: 5 } })
    expect(readUiState().chatThreads).toEqual({ p1: '_chat_x' })
  })
})

describe('readUiState', () => {
  it('returns the defaults when nothing is stored', () => {
    expect(readUiState()).toEqual(DEFAULT_UI_STATE)
  })

  it('reads back what was written', () => {
    writeUiState({ open: true, tab: 'notes' })
    expect(readUiState().open).toBe(true)
    expect(readUiState().tab).toBe('notes')
  })

  it('survives a reload with the launcher tucked', () => {
    // Tucking the launcher is a deliberate "get out of my way"; a reload must not
    // undo it. Defaults to untucked so a first-time user still sees the button.
    expect(readUiState().tucked).toBe(false)
    writeUiState({ tucked: true })
    expect(readUiState().tucked).toBe(true)
  })

  it('merges a patch over the stored state instead of replacing it', () => {
    writeUiState({ open: true, tab: 'notes' })
    writeUiState({ hidden: true })
    const s = readUiState()
    expect(s.open).toBe(true)
    expect(s.tab).toBe('notes')
    expect(s.hidden).toBe(true)
  })

  it('falls back to the defaults on unparseable JSON', () => {
    writeSlice('ui', '{not json')
    expect(readUiState()).toEqual(DEFAULT_UI_STATE)
  })

  it('falls back per field on wrong-typed values, keeping the good ones', () => {
    localStorage.setItem(
      'zidl.ui',
      JSON.stringify({ open: 'yes', tab: 'nope', hidden: true, toolbar: { x: 'far', y: 40 } }),
    )
    const s = readUiState()
    expect(s.open).toBe(false) // bad type → default
    expect(s.tab).toBe('tasks') // not a known tab → default
    expect(s.hidden).toBe(true) // good value survives
    expect(s.toolbar.x).toBe(0) // bad type → default
    expect(s.toolbar.y).toBe(40) // good value survives
  })

  it('falls back to the tasks tab when a stale bugs tab is persisted', () => {
    writeSlice('ui', { v: 1, tab: 'bugs' })
    expect(readUiState().tab).toBe('tasks')
  })

  it('returns the defaults when localStorage throws on read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readUiState()).toEqual(DEFAULT_UI_STATE)
  })

  it('swallows a localStorage write that throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => writeUiState({ open: true })).not.toThrow()
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { readUiState, writeUiState } from '@/utils/uiState'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())

describe('ui state: drawer and active task', () => {
  it('starts undecided, which the panel reads as the chat in front', () => {
    expect(readUiState().drawer).toBeNull()
    expect(readUiState().activeTaskId).toBeNull()
  })

  it('round-trips both', () => {
    writeUiState({ drawer: true, activeTaskId: 't1' })
    expect(readUiState()).toMatchObject({ drawer: true, activeTaskId: 't1' })
    writeUiState({ drawer: false, activeTaskId: null })
    expect(readUiState()).toMatchObject({ drawer: false, activeTaskId: null })
  })

  it('falls back when the stored values are the wrong type', () => {
    writeSlice('ui', { drawer: 'yes', activeTaskId: 7, tab: 'notes' })
    const state = readUiState()
    expect(state.drawer).toBeNull()
    expect(state.activeTaskId).toBeNull()
    expect(state.tab).toBe('notes')
  })
})

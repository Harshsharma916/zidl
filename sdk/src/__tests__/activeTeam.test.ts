import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { readActiveTeam, writeActiveTeam } from '@/utils/activeTeam'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('activeTeam', () => {
  it('reads empty state when nothing is stored', () => {
    expect(readActiveTeam()).toEqual({ teamId: null, meId: null })
  })

  it('round-trips a team and a member', () => {
    writeActiveTeam({ teamId: 'tm_web', meId: 'usr_ann' })
    expect(readActiveTeam()).toEqual({ teamId: 'tm_web', meId: 'usr_ann' })
  })

  // Read-merge-write, so switching team does not silently clear "I am" and
  // declaring yourself does not clear the team.
  it('merges a partial write', () => {
    writeActiveTeam({ teamId: 'tm_web', meId: 'usr_ann' })
    writeActiveTeam({ teamId: 'tm_api' })
    expect(readActiveTeam()).toEqual({ teamId: 'tm_api', meId: 'usr_ann' })
  })

  it('clears a field written as null', () => {
    writeActiveTeam({ teamId: 'tm_web', meId: 'usr_ann' })
    writeActiveTeam({ meId: null })
    expect(readActiveTeam()).toEqual({ teamId: 'tm_web', meId: null })
  })

  it('discards a corrupt blob field by field rather than wholesale', () => {
    writeSlice('activeTeam', { teamId: 42, meId: 'usr_ann' })
    expect(readActiveTeam()).toEqual({ teamId: null, meId: 'usr_ann' })
  })

  it('survives unparseable storage', () => {
    writeSlice('activeTeam', 'not json')
    expect(readActiveTeam()).toEqual({ teamId: null, meId: null })
  })

  it('never throws when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => writeActiveTeam({ teamId: 'tm_web' })).not.toThrow()
  })
})

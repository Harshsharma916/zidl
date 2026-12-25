import { describe, it, expect, beforeEach } from 'vitest'
import { readActiveProject, writeActiveProject } from '../utils/activeProject'
import { writeSlice } from '@/utils/store'

beforeEach(() => localStorage.clear())

describe('activeProject store', () => {
  it('round-trips a project', () => {
    expect(readActiveProject()).toBeNull()
    writeActiveProject({ id: 'p1', name: 'A', writeKey: 'pk_1' })
    expect(readActiveProject()).toEqual({ id: 'p1', name: 'A', writeKey: 'pk_1' })
  })

  it('clears with null and tolerates corrupt data', () => {
    writeActiveProject({ id: 'p1', name: 'A', writeKey: 'pk_1' })
    writeActiveProject(null)
    expect(readActiveProject()).toBeNull()
    writeSlice('activeProject', '{not json')
    expect(readActiveProject()).toBeNull()
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Dexie from 'dexie'
import { migrateLegacyStore } from '@/utils/migrateLegacyStore'
import { readSlice } from '@/utils/store'
import * as api from '@/utils/api'
import { createTask } from '@common/session'

const opts = { apiBase: 'https://api.test', zidlKey: 'zk_1', projectId: 'p1' }

async function seedLegacy(tasks: unknown[] = [], notes: unknown[] = [], drawings: unknown[] = []) {
  const db = new Dexie('ZidlSession')
  db.version(4).stores({
    meta: 'id', tasks: 'id, route, status, severity', notes: 'id, route, scope',
    drawings: 'id, route', steps: 'id, t', dirty: 'id, kind',
  })
  await db.open()
  if (tasks.length) await db.table('tasks').bulkPut(tasks)
  if (notes.length) await db.table('notes').bulkPut(notes)
  if (drawings.length) await db.table('drawings').bulkPut(drawings)
  db.close()
}

beforeEach(async () => {
  localStorage.clear()
  await Dexie.delete('ZidlSession')
  vi.spyOn(api, 'publishBoard').mockResolvedValue({ board: {} as never })
})
afterEach(() => vi.restoreAllMocks())

describe('migrateLegacyStore', () => {
  it('skips when there is no legacy database', async () => {
    expect(await migrateLegacyStore(opts)).toBe('empty')
    expect(api.publishBoard).not.toHaveBeenCalled()
  })

  it('uploads legacy rows and drops the database', async () => {
    await seedLegacy([createTask({ route: '/x', title: 'Old work' })])
    expect(await migrateLegacyStore(opts)).toBe('migrated')

    const patch = (api.publishBoard as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][3]
    expect((patch as { tasks: { title: string }[] }).tasks[0].title).toBe('Old work')
    expect(await Dexie.exists('ZidlSession')).toBe(false)
  })

  it('slims legacy drawings before uploading them', async () => {
    await seedLegacy([], [], [{
      id: 'd1', route: '/a', viewContext: '', captureW: 1, captureH: 1,
      scene: { elements: [{ id: 'e1', type: 'rectangle', version: 1, versionNonce: 1, isDeleted: false, seed: 1, customData: { x: 1 } }] },
    }])
    await migrateLegacyStore(opts)
    const patch = (api.publishBoard as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][3] as {
      drawings: { scene: { elements: Record<string, unknown>[] } }[]
    }
    expect(patch.drawings[0].scene.elements[0]).not.toHaveProperty('customData')
    expect(patch.drawings[0].scene.elements[0].version).toBe(1)
  })

  it('does not run twice', async () => {
    await seedLegacy([createTask({ route: '/x', title: 'Once' })])
    await migrateLegacyStore(opts)
    expect(await migrateLegacyStore(opts)).toBe('skipped')
    expect(api.publishBoard).toHaveBeenCalledTimes(1)
  })

  // Losing someone's unpublished work to a transient 500 is the one outcome
  // this migration exists to prevent.
  it('keeps the database when the upload fails, so the next load retries', async () => {
    vi.spyOn(api, 'publishBoard').mockRejectedValue(new Error('offline'))
    await seedLegacy([createTask({ route: '/x', title: 'Precious' })])
    expect(await migrateLegacyStore(opts)).toBe('failed')
    expect(await Dexie.exists('ZidlSession')).toBe(true)
    expect(readSlice('migrated', (r) => r ?? null)).toBeNull()
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import Dexie from 'dexie'
import { db, SUPERSEDED_DBS, migrateLocalDbs } from '@/utils/db'

const OLD_SCHEMAS: Record<string, Record<string, string>> = {
  ZidlWorkspace: { handles: 'projectId', originals: 'key, taskId', meta: 'key' },
  ZidlDrawingQueue: { pendingDrawings: 'key, projectId, queuedAt' },
  ZidlSteps: { steps: 'id, t' },
}

async function seedOld(name: string, rows: Record<string, unknown[]>): Promise<void> {
  const old = new Dexie(name)
  old.version(1).stores(OLD_SCHEMAS[name])
  await old.open()
  for (const [table, r] of Object.entries(rows)) await old.table(table).bulkPut(r)
  old.close()
}

const original = (over = {}) => ({ key: 't1\u0000a.ts', taskId: 't1', path: 'a.ts', original: 'before', written: null, ...over })
const queued = (over = {}) => ({
  key: 'p1|/x', projectId: 'p1', surface: '/x', drawingId: 'd1',
  scene: { elements: [] }, captureW: 1, captureH: 1, queuedAt: 10, ...over,
})

beforeEach(async () => {
  await Promise.all(SUPERSEDED_DBS.map((n) => Dexie.delete(n)))
  if (!db.isOpen()) await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('unified database', () => {
  it('holds every store in one database', () => {
    expect(db.name).toBe('Zidl')
    expect(db.tables.map((t) => t.name).sort()).toEqual([
      'chatChanges', 'chatImages', 'chatMessages', 'handles', 'meta', 'originals', 'pendingDrawings', 'steps',
    ])
  })

  it('carries the workspace across and drops the old database', async () => {
    await seedOld('ZidlWorkspace', {
      handles: [{ projectId: 'p1', handle: { kind: 'directory' } }],
      originals: [original()],
      meta: [{ key: 'machineId', value: 'm-42' }],
    })
    await migrateLocalDbs(db)

    expect(await db.handles.get('p1')).toMatchObject({ handle: { kind: 'directory' } })
    expect(await db.originals.get('t1\u0000a.ts')).toMatchObject({ original: 'before' })
    expect(await db.meta.get('machineId')).toMatchObject({ value: 'm-42' })
    expect(await Dexie.exists('ZidlWorkspace')).toBe(false)
  })

  // Queued strokes are not on the server yet: dropping them loses a user's work.
  it('carries queued drawings across and drops the old database', async () => {
    await seedOld('ZidlDrawingQueue', { pendingDrawings: [queued()] })
    await migrateLocalDbs(db)

    expect(await db.pendingDrawings.get('p1|/x')).toMatchObject({ drawingId: 'd1', queuedAt: 10 })
    expect(await Dexie.exists('ZidlDrawingQueue')).toBe(false)
  })

  // The recorder buffer prunes itself to 30 minutes and never leaves the browser.
  it('drops the step buffer without carrying its rows', async () => {
    await seedOld('ZidlSteps', { steps: [{ id: 's1', t: 1, kind: 'click' }] })
    await migrateLocalDbs(db)

    expect(await db.steps.count()).toBe(0)
    expect(await Dexie.exists('ZidlSteps')).toBe(false)
  })

  it('does nothing when there is no old database', async () => {
    await migrateLocalDbs(db)
    expect(await db.originals.count()).toBe(0)
  })

  // A delete blocked by a second tab leaves the old database in place, so the
  // next load copies again — it must not put stale rows over current ones.
  it('never overwrites a row the unified database already has', async () => {
    await db.originals.put(original({ original: 'current' }))
    await db.pendingDrawings.put(queued({ queuedAt: 99, drawingId: 'newer' }))
    await seedOld('ZidlWorkspace', { originals: [original({ original: 'stale' })] })
    await seedOld('ZidlDrawingQueue', { pendingDrawings: [queued({ queuedAt: 10, drawingId: 'older' })] })
    await migrateLocalDbs(db)

    expect(await db.originals.get('t1\u0000a.ts')).toMatchObject({ original: 'current' })
    expect(await db.pendingDrawings.get('p1|/x')).toMatchObject({ drawingId: 'newer' })
  })

  // Opening the database is what triggers the copy, so nothing reads an empty
  // store while it is still running.
  it('runs the migration when the database opens', async () => {
    db.close()
    await seedOld('ZidlWorkspace', { meta: [{ key: 'machineId', value: 'm-on-open' }] })
    await db.open()

    expect(await db.meta.get('machineId')).toMatchObject({ value: 'm-on-open' })
    expect(await Dexie.exists('ZidlWorkspace')).toBe(false)
  })

  // Browsers that ran the panel before local chat hold a version 1 database.
  it('keeps the board, folder and unsent drawings when upgrading from version 1', async () => {
    db.close()
    await Dexie.delete('Zidl')
    const v1 = new Dexie('Zidl')
    v1.version(1).stores({ steps: 'id, t', ...OLD_SCHEMAS.ZidlWorkspace, ...OLD_SCHEMAS.ZidlDrawingQueue })
    await v1.open()
    await v1.table('meta').put({ key: 'demoBoard', value: '{"id":"b"}' })
    await v1.table('handles').put({ projectId: 'p1', handle: { kind: 'directory' } })
    await v1.table('pendingDrawings').put(queued())
    v1.close()
    await db.open()

    expect(db.verno).toBe(2)
    expect(await db.meta.get('demoBoard')).toMatchObject({ value: '{"id":"b"}' })
    expect(await db.handles.get('p1')).toBeDefined()
    expect(await db.pendingDrawings.get('p1|/x')).toMatchObject({ drawingId: 'd1' })
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { db } from '@/utils/db'
import {
  __resetForTests,
  forgetOriginal,
  getOriginal,
  loadHandle,
  machineId,
  recordWritten,
  rememberOriginal,
  saveHandle,
} from '@/utils/workspaceStore'

beforeEach(() => __resetForTests())

describe('workspace store', () => {
  it('keeps the first original for a path and ignores later ones', async () => {
    await rememberOriginal('t1', 'a.ts', 'first')
    await rememberOriginal('t1', 'a.ts', 'second')
    expect((await getOriginal('t1', 'a.ts'))?.original).toBe('first')
  })

  it('records what was written, so a later edit on disk can be detected', async () => {
    await rememberOriginal('t1', 'a.ts', 'first')
    await recordWritten('t1', 'a.ts', 'agent version')
    expect(await getOriginal('t1', 'a.ts')).toMatchObject({ original: 'first', written: 'agent version' })
  })

  it('scopes originals by task and forgets one on request', async () => {
    await rememberOriginal('t1', 'a.ts', 'one')
    await rememberOriginal('t2', 'a.ts', 'two')
    await forgetOriginal('t1', 'a.ts')
    expect(await getOriginal('t1', 'a.ts')).toBeUndefined()
    expect((await getOriginal('t2', 'a.ts'))?.original).toBe('two')
  })

  it('remembers a null original, meaning the file did not exist', async () => {
    await rememberOriginal('t1', 'new.ts', null)
    expect(await getOriginal('t1', 'new.ts')).toMatchObject({ original: null })
  })

  it('persists a written marker even when no original was ever remembered', async () => {
    await recordWritten('t1', 'new-only.ts', 'written value')
    expect(await getOriginal('t1', 'new-only.ts')).toMatchObject({ written: 'written value' })
  })

  it('mints one machine id and keeps it', async () => {
    const first = await machineId()
    expect(first).toMatch(/.+/)
    expect(await machineId()).toBe(first)
  })

  it('still answers when browser storage is blocked or full', async () => {
    const put = vi.spyOn(db.meta, 'put').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
    const full = await machineId()
    expect(full).toMatch(/.+/)
    // The same id again, so an edit made now can still be reverted now.
    expect(await machineId()).toBe(full)
    const get = vi.spyOn(db.meta, 'get').mockRejectedValue(new DOMException('blocked', 'InvalidStateError'))
    expect(await machineId()).toBe(full)
    put.mockRestore()
    get.mockRestore()
  })

  it('stores one folder handle per project', async () => {
    await saveHandle('p1', { name: 'shop' })
    await saveHandle('p2', { name: 'other' })
    expect(await loadHandle('p1')).toMatchObject({ name: 'shop' })
    expect(await loadHandle('p3')).toBeUndefined()
  })
})

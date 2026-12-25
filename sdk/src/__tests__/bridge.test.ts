import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  BRIDGE_BASE,
  fetchBridgeChanges,
  fetchBridgeHealth,
  readBridgeToken,
  revertBridgeFile,
  streamBridgeRun,
  writeBridgeToken,
} from '@/utils/bridge'
import { SyncError } from '@/utils/api'
import { sseStream } from './helpers/sse'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status })
}

describe('bridge token storage', () => {
  it('round-trips and clears with null', () => {
    expect(readBridgeToken()).toBeNull()
    writeBridgeToken('abc123')
    expect(readBridgeToken()).toBe('abc123')
    writeBridgeToken(null)
    expect(readBridgeToken()).toBeNull()
  })
})

describe('fetchBridgeHealth', () => {
  it('reports the unauthenticated probe shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { ok: true, protocol: 1, needsToken: true })))
    const health = await fetchBridgeHealth(null)
    expect(health).toEqual({ ok: true, protocol: 1, needsToken: true, repo: undefined, claude: undefined, images: false })
  })

  it('reports repo and claude info once authenticated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { ok: true, protocol: 1, repo: '/repo', claude: { installed: true, version: '2.1.273' }, images: true })),
    )
    const health = await fetchBridgeHealth('tok')
    expect(health).toEqual({ ok: true, protocol: 1, needsToken: false, repo: '/repo', claude: { installed: true, version: '2.1.273' }, images: true })
  })

  it('guards a malformed claude field instead of trusting it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { ok: true, protocol: 1, claude: 'nope' })))
    const health = await fetchBridgeHealth('tok')
    expect(health.claude).toBeUndefined()
  })

  it('throws SyncError on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, { ok: false })))
    await expect(fetchBridgeHealth('tok')).rejects.toThrow(SyncError)
  })
})

describe('fetchBridgeHealth timeout', () => {
  // A socket that opens and then says nothing left the panel on "waiting"
  // forever, which reads exactly like a bridge that was never started.
  it('gives up on a probe that never answers rather than hanging', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
          }),
      ),
    )
    await expect(fetchBridgeHealth('tok', BRIDGE_BASE, 20)).rejects.toThrow()
  })
})

describe('fetchBridgeChanges', () => {
  it('maps well-formed rows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { files: [{ path: 'src/App.tsx', added: 2, removed: 1, diff: '-a\n+b\n' }] })),
    )
    const files = await fetchBridgeChanges('tok')
    expect(files).toEqual([{ path: 'src/App.tsx', added: 2, removed: 1, diff: '-a\n+b\n', truncated: false }])
  })

  it('falls back to an empty list when `files` is not an array', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { files: 'not-an-array' })))
    expect(await fetchBridgeChanges('tok')).toEqual([])
  })

  it('drops rows with no usable path and fills in missing numeric fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { files: [{ path: 'ok.ts' }, { added: 1 }, null, 'x'] })),
    )
    expect(await fetchBridgeChanges('tok')).toEqual([{ path: 'ok.ts', added: 0, removed: 0, diff: '', truncated: false }])
  })

  it('throws SyncError on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(404, { ok: false })))
    await expect(fetchBridgeChanges('tok')).rejects.toThrow(SyncError)
  })
})

describe('revertBridgeFile', () => {
  it('reports success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { ok: true })))
    expect(await revertBridgeFile('tok', 'src/App.tsx')).toEqual({ ok: true, error: undefined })
  })

  it('reports a bridge-side failure reason without treating it as an HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { ok: false, error: 'dirty working tree' })))
    expect(await revertBridgeFile('tok', 'src/App.tsx')).toEqual({ ok: false, error: 'dirty working tree' })
  })

  it('throws SyncError on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { ok: false })))
    await expect(revertBridgeFile('tok', 'x')).rejects.toThrow(SyncError)
  })
})

describe('streamBridgeRun', () => {
  async function collect(chunks: string[]) {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sseStream(chunks))))
    const events: unknown[] = []
    for await (const e of streamBridgeRun('tok', { prompt: 'fix it' }, new AbortController().signal)) events.push(e)
    return events
  }

  it('parses each relayed data: line', async () => {
    const events = await collect([
      'data: {"type":"system","session_id":"s1"}\n\n',
      'data: {"type":"zidl_done","code":0}\n\n',
    ])
    expect(events).toEqual([
      { type: 'system', session_id: 's1' },
      { type: 'zidl_done', code: 0 },
    ])
  })

  it('skips a malformed line instead of ending the stream', async () => {
    const events = await collect(['data: not json\n\n', 'data: {"type":"zidl_done","code":0}\n\n'])
    expect(events).toEqual([{ type: 'zidl_done', code: 0 }])
  })

  it('skips a parsed value with no string type field', async () => {
    const events = await collect(['data: {"no_type":true}\n\n', 'data: {"type":"zidl_done","code":0}\n\n'])
    expect(events).toEqual([{ type: 'zidl_done', code: 0 }])
  })

  it('throws SyncError on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { ok: false })))
    const run = async () => {
      for await (const _e of streamBridgeRun('tok', { prompt: 'x' }, new AbortController().signal)) {
        /* draining */
      }
    }
    await expect(run()).rejects.toThrow(SyncError)
  })
})

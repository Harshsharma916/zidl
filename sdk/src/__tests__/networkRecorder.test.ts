import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatNetworkLog,
  isRecordingNetwork,
  networkEntryCount,
  resetNetworkRecorder,
  resumeNetworkRecording,
  startNetworkRecording,
  stopNetworkRecording,
  takeNetworkLog,
} from '@/utils/networkRecorder'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('networkRecorder', () => {
  let original: typeof fetch
  beforeEach(() => {
    original = window.fetch
    window.fetch = vi.fn(async () => json({ ok: false }, 500)) as unknown as typeof fetch
  })
  afterEach(() => {
    resetNetworkRecorder()
    window.fetch = original
  })

  it('records only between start and stop, and restores fetch', async () => {
    const inner = window.fetch
    await window.fetch('/api/before')
    startNetworkRecording(window)
    expect(isRecordingNetwork()).toBe(true)
    await window.fetch('/api/save', { method: 'post', body: '{"name":"x"}' })
    stopNetworkRecording()
    expect(window.fetch).toBe(inner)
    await window.fetch('/api/after')

    expect(networkEntryCount()).toBe(1)
    await new Promise((r) => setTimeout(r, 0))
    const log = takeNetworkLog()
    expect(log).toContain('- POST /api/save → 500')
    expect(log).toContain('request: {"name":"x"}')
    expect(log).toContain('response: {"ok":false}')
    expect(log).not.toContain('/api/before')
    expect(log).not.toContain('/api/after')
    // Taken once: the next message starts clean.
    expect(takeNetworkLog()).toBe('')
  })

  it("leaves out Zidl's own calls and the ignored API base", async () => {
    startNetworkRecording(window, { ignore: ['https://api.zidl.io/v1'] })
    await window.fetch('https://api.anthropic.com/v1/messages')
    await window.fetch('https://api.zidl.io/v1/tasks')
    await window.fetch('http://127.0.0.1:4319/run')
    expect(networkEntryCount()).toBe(0)
  })

  it('blanks secret-looking query values', async () => {
    startNetworkRecording(window)
    await window.fetch('https://example.com/data?access_token=abc&page=2')
    expect(takeNetworkLog()).toContain('https://example.com/data?access_token=REDACTED&page=2')
  })

  it('records a request that never got a response, and still throws it', async () => {
    window.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    startNetworkRecording(window)
    await expect(window.fetch('/api/down')).rejects.toThrow('Failed to fetch')
    expect(takeNetworkLog()).toContain('- GET /api/down → failed (Failed to fetch)')
  })

  it('keeps the newest calls when the log is too long', () => {
    const big = Array.from({ length: 40 }, (_, i) => ({
      method: 'GET',
      url: `/api/${i}`,
      status: 200,
      ms: 1,
      responseBody: 'x'.repeat(1000),
    }))
    const out = formatNetworkLog(big)
    expect(out).toContain('/api/39 ')
    expect(out).not.toContain('/api/0 ')
  })
})

describe('networkRecorder across a reload', () => {
  let original: typeof fetch
  beforeEach(() => {
    original = window.fetch
    window.fetch = vi.fn(async () => json({ ok: true })) as unknown as typeof fetch
  })
  afterEach(() => {
    resetNetworkRecorder()
    window.sessionStorage.clear()
    window.fetch = original
  })

  // The module's memory is what a reload wipes; sessionStorage is what stays.
  const reload = () => {
    const stored = window.sessionStorage.getItem('zidl.network')
    stopNetworkRecording()
    resetNetworkRecorder()
    if (stored) window.sessionStorage.setItem('zidl.network', stored)
  }

  it('keeps the calls and carries on recording after a reload', async () => {
    startNetworkRecording(window)
    await window.fetch('/api/before')
    reload()

    expect(isRecordingNetwork()).toBe(true)
    expect(networkEntryCount()).toBe(1)
    resumeNetworkRecording(window)
    await window.fetch('/api/after')

    const log = takeNetworkLog()
    expect(log).toMatch(/\/api\/before[\s\S]*\(page reloaded\)[\s\S]*\/api\/after/)
  })

  it('keeps a stopped take, without recording again', async () => {
    startNetworkRecording(window)
    await window.fetch('/api/one')
    stopNetworkRecording()
    reload()

    resumeNetworkRecording(window)
    expect(isRecordingNetwork()).toBe(false)
    expect(networkEntryCount()).toBe(1)
    await window.fetch('/api/two')
    expect(takeNetworkLog()).not.toContain('/api/two')
  })

  it('does not come back once sent', async () => {
    startNetworkRecording(window)
    await window.fetch('/api/one')
    stopNetworkRecording()
    takeNetworkLog()
    reload()
    expect(networkEntryCount()).toBe(0)
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadCapture, __resetForTests } from '@/utils/loadCapture'
import { setEmbedScriptSrc } from '@/utils/scriptUrl'

const fakeCapture = { captureRegion: () => null } as unknown as NonNullable<Window['ZidlCapture']>

beforeEach(() => {
  __resetForTests()
  setEmbedScriptSrc('https://cdn.test/v/1.0.0/embed.js')
  delete (window as { ZidlCapture?: unknown }).ZidlCapture
  document.head.innerHTML = ''
})

/** The script tag never loads in jsdom, so drive its handlers by hand. */
function lastScript(): HTMLScriptElement {
  const scripts = [...document.head.querySelectorAll('script')]
  return scripts[scripts.length - 1] as HTMLScriptElement
}

describe('loadCapture', () => {
  it('returns the global straight away when the bundle is already there', async () => {
    ;(window as { ZidlCapture?: unknown }).ZidlCapture = fakeCapture
    expect(await loadCapture(document)).toBe(fakeCapture)
    expect(document.head.querySelector('script')).toBeNull()
  })

  it('injects capture.js beside embed.js and resolves once the global appears', async () => {
    const promise = loadCapture(document)
    const script = lastScript()
    expect(script.src).toBe('https://cdn.test/v/1.0.0/capture.js')
    ;(window as { ZidlCapture?: unknown }).ZidlCapture = fakeCapture
    script.onload?.(new Event('load'))
    expect(await promise).toBe(fakeCapture)
  })

  it('shares one in-flight load between callers', async () => {
    const first = loadCapture(document)
    const second = loadCapture(document)
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
    ;(window as { ZidlCapture?: unknown }).ZidlCapture = fakeCapture
    lastScript().onload?.(new Event('load'))
    expect(await first).toBe(await second)
  })

  it('rejects when the script loads without defining the global, and allows a retry', async () => {
    const promise = loadCapture(document)
    lastScript().onload?.(new Event('load'))
    await expect(promise).rejects.toThrow(/capture global missing/)

    const retry = loadCapture(document)
    ;(window as { ZidlCapture?: unknown }).ZidlCapture = fakeCapture
    lastScript().onload?.(new Event('load'))
    expect(await retry).toBe(fakeCapture)
  })

  it('rejects when the script failed to load, and when no url can be derived', async () => {
    const failing = loadCapture(document)
    lastScript().onerror?.(new Event('error'))
    await expect(failing).rejects.toThrow(/failed to load capture.js/)

    __resetForTests()
    setEmbedScriptSrc(null)
    const noUrl = vi.spyOn(document, 'currentScript', 'get').mockReturnValue(null)
    await expect(loadCapture(document)).rejects.toThrow(/cannot derive capture.js url/)
    noUrl.mockRestore()
  })
})

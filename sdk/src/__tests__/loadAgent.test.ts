import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadAgent, __resetForTests } from '@/utils/loadAgent'
import { setEmbedScriptSrc } from '@/utils/scriptUrl'

const fakeAgent = { toolSpecs: [] } as unknown as NonNullable<Window['ZidlAgent']>

beforeEach(() => {
  __resetForTests()
  setEmbedScriptSrc('https://cdn.test/v/1.0.0/embed.js')
  delete (window as { ZidlAgent?: unknown }).ZidlAgent
  document.head.innerHTML = ''
})

/** The script tag never loads in jsdom, so drive its handlers by hand. */
function lastScript(): HTMLScriptElement {
  const scripts = [...document.head.querySelectorAll('script')]
  return scripts[scripts.length - 1] as HTMLScriptElement
}

describe('loadAgent', () => {
  it('returns the global straight away when the bundle is already there', async () => {
    ;(window as { ZidlAgent?: unknown }).ZidlAgent = fakeAgent
    expect(await loadAgent(document)).toBe(fakeAgent)
    expect(document.head.querySelector('script')).toBeNull()
  })

  it('injects agent.js beside embed.js and resolves once the global appears', async () => {
    const promise = loadAgent(document)
    const script = lastScript()
    expect(script.src).toBe('https://cdn.test/v/1.0.0/agent.js')
    ;(window as { ZidlAgent?: unknown }).ZidlAgent = fakeAgent
    script.onload?.(new Event('load'))
    expect(await promise).toBe(fakeAgent)
  })

  it('shares one in-flight load between callers', async () => {
    const first = loadAgent(document)
    const second = loadAgent(document)
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
    ;(window as { ZidlAgent?: unknown }).ZidlAgent = fakeAgent
    lastScript().onload?.(new Event('load'))
    expect(await first).toBe(await second)
  })

  it('rejects when the script loads without defining the global, and allows a retry', async () => {
    const promise = loadAgent(document)
    lastScript().onload?.(new Event('load'))
    await expect(promise).rejects.toThrow(/agent global missing/)

    const retry = loadAgent(document)
    ;(window as { ZidlAgent?: unknown }).ZidlAgent = fakeAgent
    lastScript().onload?.(new Event('load'))
    expect(await retry).toBe(fakeAgent)
  })

  it('rejects when the script failed to load, and when no url can be derived', async () => {
    const failing = loadAgent(document)
    lastScript().onerror?.(new Event('error'))
    await expect(failing).rejects.toThrow(/failed to load agent.js/)

    __resetForTests()
    setEmbedScriptSrc(null)
    const noUrl = vi.spyOn(document, 'currentScript', 'get').mockReturnValue(null)
    await expect(loadAgent(document)).rejects.toThrow(/cannot derive agent.js url/)
    noUrl.mockRestore()
  })
})

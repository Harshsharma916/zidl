import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  clearSourceMapCache,
  normaliseSource,
  resolveFrame,
} from '../components/DevScribePanel/modules/PinCapture/utils/sourceMap'
import { resolveMarkSource } from '../components/DevScribePanel/modules/PinCapture/utils/resolveMarkSource'
import type { ScreenMark } from '../utils/mark'

// Base64-VLQ encoder, so the fixtures below can be written as plain numbers
// rather than as opaque strings nobody can check by eye.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function vlq(n: number): string {
  let v = n < 0 ? (-n << 1) | 1 : n << 1
  let out = ''
  do {
    let digit = v & 31
    v >>>= 5
    if (v > 0) digit |= 32
    out += B64[digit]
  } while (v > 0)
  return out
}
const segment = (fields: number[]) => fields.map(vlq).join('')

// One generated line holding two elements, mapping back to lines 10 and 122 of
// a single source file — the shape a bundled JSX line actually has.
const MAPPINGS = [
  segment([0, 0, 9, 4]), // gen col 0   -> src line 10,  col 5
  segment([20, 0, 112, 6]), // gen col 20 -> src line 122, col 11
].join(',')

const PLAIN_MAP = {
  version: 3,
  sources: ['file:///Users/you/app/src/components/Cart.tsx'],
  mappings: `;${MAPPINGS}`, // generated line 2 (1-based) holds the mappings
}

describe('normaliseSource', () => {
  it('turns a file:// source into an absolute path', () => {
    expect(normaliseSource('file:///Users/you/app/src/Cart.tsx')).toBe(
      '/Users/you/app/src/Cart.tsx',
    )
  })

  it('strips bundler namespaces down to a repo-relative path', () => {
    expect(normaliseSource('webpack://_N_E/./src/Cart.tsx')).toBe('src/Cart.tsx')
    expect(normaliseSource('turbopack:///[project]/src/Cart.tsx')).toBe('src/Cart.tsx')
  })

  it('unwraps a vite /@fs path back to disk', () => {
    expect(normaliseSource('/@fs/Users/you/app/src/Cart.tsx')).toBe(
      '/Users/you/app/src/Cart.tsx',
    )
  })

  it('applies sourceRoot to a relative source', () => {
    expect(normaliseSource('./Cart.tsx', '/Users/you/app/src')).toBe(
      '/Users/you/app/src/Cart.tsx',
    )
  })
})

describe('resolveFrame', () => {
  beforeEach(() => {
    clearSourceMapCache()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubFetch(routes: Record<string, unknown>) {
    const fetchMock = vi.fn(async (url: string) => {
      const body = routes[url]
      if (body === undefined) return { ok: false, status: 404 } as unknown as Response
      return {
        ok: true,
        status: 200,
        json: async () => body,
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      } as unknown as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('maps a bundled position to the original file, line and column', async () => {
    stubFetch({ 'http://localhost:3000/chunk.js.map': PLAIN_MAP })
    // Stack coordinates are 1-based; generated line 2, column 21 sits just past
    // the second segment's start.
    const hit = await resolveFrame({
      url: 'http://localhost:3000/chunk.js',
      line: 2,
      column: 21,
    })
    expect(hit).toEqual({
      file: '/Users/you/app/src/components/Cart.tsx',
      line: 122,
      column: 11,
    })
  })

  it('takes the mapping at or before the column, since a call site need not be a boundary', async () => {
    stubFetch({ 'http://localhost:3000/chunk.js.map': PLAIN_MAP })
    const hit = await resolveFrame({
      url: 'http://localhost:3000/chunk.js',
      line: 2,
      column: 15, // between the two segments
    })
    expect(hit?.line).toBe(10)
  })

  it('reads an index map through the section that owns the position', async () => {
    // Section offsets are 0-based; this one starts at generated line 100.
    const indexMap = {
      version: 3,
      sections: [
        { offset: { line: 0, column: 0 }, map: { sources: ['file:///other.tsx'], mappings: '' } },
        { offset: { line: 100, column: 0 }, map: PLAIN_MAP },
      ],
    }
    stubFetch({ 'http://localhost:3000/chunk.js.map': indexMap })
    const hit = await resolveFrame({
      url: 'http://localhost:3000/chunk.js',
      line: 102, // section-local generated line 2
      column: 21,
    })
    expect(hit).toEqual({
      file: '/Users/you/app/src/components/Cart.tsx',
      line: 122,
      column: 11,
    })
  })

  it('falls back to the sourceMappingURL comment when there is no .map sibling', async () => {
    const inline = `data:application/json;base64,${btoa(JSON.stringify(PLAIN_MAP))}`
    stubFetch({
      'http://localhost:5173/src/Cart.tsx?t=1': `code();\n//# sourceMappingURL=${inline}`,
    })
    const hit = await resolveFrame({
      url: 'http://localhost:5173/src/Cart.tsx?t=1',
      line: 2,
      column: 21,
    })
    expect(hit?.file).toBe('/Users/you/app/src/components/Cart.tsx')
  })

  it('fetches a bundle map once however many pins ask for it', async () => {
    const fetchMock = stubFetch({ 'http://localhost:3000/chunk.js.map': PLAIN_MAP })
    const frame = { url: 'http://localhost:3000/chunk.js', line: 2, column: 21 }
    await Promise.all([resolveFrame(frame), resolveFrame(frame), resolveFrame(frame)])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives up quietly when the dev server serves no map', async () => {
    stubFetch({})
    expect(
      await resolveFrame({ url: 'http://localhost:3000/chunk.js', line: 2, column: 21 }),
    ).toBeNull()
  })
})

describe('resolveMarkSource', () => {
  beforeEach(() => {
    clearSourceMapCache()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const mark = (over: Partial<ScreenMark> = {}): ScreenMark => ({
    x: 10,
    y: 10,
    appUrl: 'http://localhost:3000',
    route: '/',
    ...over,
  })

  function stub(routes: Record<string, unknown>) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = routes[url]
        if (body === undefined) return { ok: false, status: 404 } as unknown as Response
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => JSON.stringify(body),
        } as unknown as Response
      }),
    )
  }

  it('fills in the file React 19 could not name synchronously', async () => {
    stub({ 'http://localhost:3000/chunk.js.map': PLAIN_MAP })
    const resolved = await resolveMarkSource(
      mark({ bundledFrames: [{ url: 'http://localhost:3000/chunk.js', line: 2, column: 21 }] }),
    )
    expect(resolved.detectedFile).toBe('/Users/you/app/src/components/Cart.tsx')
    expect(resolved.detectedLine).toBe(122)
    expect(resolved.columnNumber).toBe(11)
    expect(resolved.detectionMethod).toBe('react-debug-stack')
  })

  it('climbs past a frame that resolves into a dependency', async () => {
    const vendorMap = {
      version: 3,
      sources: ['file:///Users/you/app/node_modules/antd/es/button/index.js'],
      mappings: `;${segment([0, 0, 9, 4])}`,
    }
    stub({
      'http://localhost:3000/vendor.js.map': vendorMap,
      'http://localhost:3000/chunk.js.map': PLAIN_MAP,
    })
    const resolved = await resolveMarkSource(
      mark({
        bundledFrames: [
          { url: 'http://localhost:3000/vendor.js', line: 2, column: 1 },
          { url: 'http://localhost:3000/chunk.js', line: 2, column: 21 },
        ],
      }),
    )
    expect(resolved.detectedFile).toBe('/Users/you/app/src/components/Cart.tsx')
  })

  it('leaves a React 18 mark alone — _debugSource already answered', async () => {
    const already = mark({ detectedFile: '/Users/you/app/src/Old.tsx', detectedLine: 1 })
    expect(await resolveMarkSource(already)).toBe(already)
  })

  it('returns the mark unchanged when nothing resolves', async () => {
    stub({})
    const m = mark({ bundledFrames: [{ url: 'http://localhost:3000/chunk.js', line: 2, column: 1 }] })
    expect(await resolveMarkSource(m)).toBe(m)
  })

  it('never lets a hanging dev server hold up the pin', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const m = mark({ bundledFrames: [{ url: 'http://localhost:3000/chunk.js', line: 2, column: 1 }] })
    expect(await resolveMarkSource(m, { timeoutMs: 10 })).toBe(m)
  })
})

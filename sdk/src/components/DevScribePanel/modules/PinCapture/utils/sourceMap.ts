// A minimal source-map consumer, enough to turn one bundled position into the
// original file:line:column.
//
// It exists because React 19 stopped carrying `_debugSource` on fibers. What it
// carries instead (`_debugStack`) points into the DEV BUNDLE — for Next 15/16
// on Turbopack, something like
// `http://localhost:3000/_next/static/chunks/src_9b32e5e2._.js:1782:227`. The
// dev server already publishes the map that turns that back into
// `/Users/you/app/src/components/Cart.tsx:122:11`; nothing else does that
// translation for us in the browser.
//
// Deliberately not a general library: one lookup, one position, no names, no
// reverse mapping. Everything here runs in dev only — a production build ships
// neither `_debugStack` nor maps, and the caller falls back to the component
// name exactly as before.

export interface BundledFrame {
  /** Absolute URL of the bundled file, as it appears in the stack. */
  url: string
  /** 1-based, as stack traces report. */
  line: number
  /** 1-based, as stack traces report. */
  column: number
}

export interface OriginalPosition {
  /** Normalised: an absolute path when the map carries one, else repo-relative. */
  file: string
  /** 1-based. */
  line: number
  /** 1-based. */
  column: number
}

interface PlainMap {
  sources: (string | null)[]
  sourceRoot?: string
  mappings: string
}

interface IndexMap {
  sections: { offset: { line: number; column: number }; map: PlainMap }[]
}

type AnyMap = PlainMap | IndexMap

const isIndexMap = (m: AnyMap): m is IndexMap => Array.isArray((m as IndexMap).sections)

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_INDEX = new Map<string, number>([...B64].map((c, i) => [c, i]))

/** Base64-VLQ: 5 data bits per char, bit 6 continues, LSB of the first is sign. */
function decodeVlq(segment: string): number[] {
  const out: number[] = []
  let value = 0
  let shift = 0
  for (const ch of segment) {
    const digit = B64_INDEX.get(ch)
    if (digit === undefined) return out
    value += (digit & 31) << shift
    if (digit & 32) {
      shift += 5
      continue
    }
    const negative = value & 1
    value >>= 1
    out.push(negative ? -value : value)
    value = 0
    shift = 0
  }
  return out
}

/**
 * The mapping at or before (line, column) — both 0-based, generated-file
 * coordinates.
 *
 * "At or before" rather than exact because a stack column points at the start
 * of the *call*, which need not be a segment boundary. The nearest preceding
 * segment on the same line is the standard resolution, and is what puts a JSX
 * frame on its own element rather than the enclosing statement.
 *
 * The source/line/column fields are deltas that accumulate across the WHOLE
 * file, so every line before the target still has to be walked; only the
 * generated column resets per line.
 */
function lookup(map: PlainMap, line: number, column: number): OriginalPosition | null {
  let srcIdx = 0
  let srcLine = 0
  let srcCol = 0
  const lines = (map.mappings ?? '').split(';')
  if (line >= lines.length) return null

  for (let i = 0; i <= line; i++) {
    let genCol = 0
    let best: OriginalPosition | null = null
    for (const segment of lines[i].split(',')) {
      if (!segment) continue
      const fields = decodeVlq(segment)
      genCol += fields[0]
      if (fields.length < 4) continue
      srcIdx += fields[1]
      srcLine += fields[2]
      srcCol += fields[3]
      if (i === line && genCol <= column) {
        const source = map.sources[srcIdx]
        if (source)
          best = {
            file: normaliseSource(source, map.sourceRoot),
            line: srcLine + 1,
            column: srcCol + 1,
          }
      }
    }
    if (i === line) return best
  }
  return null
}

/**
 * Turn a map's `sources` entry into a path a human (and an editor) can use.
 *
 * Every bundler spells this differently, and only some spellings survive as an
 * absolute path — which is the difference between "Open in code" working and
 * being disabled:
 *
 *   file:///Users/you/app/src/Cart.tsx   Turbopack        -> absolute
 *   webpack://_N_E/./src/Cart.tsx        webpack          -> src/Cart.tsx
 *   turbopack:///[project]/src/Cart.tsx  Turbopack (alt)  -> src/Cart.tsx
 *   /@fs/Users/you/app/src/Cart.tsx      Vite (linked dep)-> absolute
 */
export function normaliseSource(source: string, sourceRoot?: string): string {
  let s = source
  if (sourceRoot && !/^(\w+:)?\/\//.test(s) && !s.startsWith('/')) {
    s = `${sourceRoot.replace(/\/$/, '')}/${s.replace(/^\.\//, '')}`
  }
  if (s.startsWith('file://')) {
    try {
      return decodeURIComponent(new URL(s).pathname)
    } catch {
      return s.slice('file://'.length)
    }
  }
  if (s.startsWith('/@fs/')) return s.slice('/@fs'.length)
  // Scheme-prefixed bundler namespaces: drop the scheme and the namespace
  // segment, then the `./` and `[project]/` markers they wrap paths in.
  if (/^(webpack|turbopack|rollup|vite|ng):\/\//.test(s)) {
    s = s.replace(/^\w+:\/\/[^/]*\//, '')
  }
  return s.replace(/^\[project\]\//, '').replace(/^\.\//, '')
}

// One in-flight fetch per bundle URL, kept for the page's lifetime: a burst of
// pins in the same component would otherwise re-download the same multi-megabyte
// dev chunk once per pin.
const mapCache = new Map<string, Promise<AnyMap | null>>()

async function fetchJson(url: string): Promise<AnyMap | null> {
  const res = await fetch(url)
  if (!res.ok) return null
  return (await res.json()) as AnyMap
}

/**
 * Find and parse the map for a bundled file.
 *
 * The `.map` sibling is tried first and covers webpack and Turbopack without
 * reading the bundle at all — dev chunks are large, and the only thing we would
 * want from one is its last line. Reading the file is the fallback, and the only
 * route to Vite's inline `data:` maps.
 */
async function loadMap(bundleUrl: string): Promise<AnyMap | null> {
  const cached = mapCache.get(bundleUrl)
  if (cached) return cached
  const task = (async () => {
    try {
      if (!bundleUrl.includes('?')) {
        const sibling = await fetchJson(`${bundleUrl}.map`).catch(() => null)
        if (sibling) return sibling
      }
      const res = await fetch(bundleUrl)
      if (!res.ok) return null
      const text = await res.text()
      // Last one wins: a bundle can contain the string in its own source.
      const matches = [...text.matchAll(/\/\/[#@]\s*sourceMappingURL=(\S+)/g)]
      const ref = matches[matches.length - 1]?.[1]
      if (!ref) return null
      if (ref.startsWith('data:')) {
        const comma = ref.indexOf(',')
        const meta = ref.slice(0, comma)
        const payload = ref.slice(comma + 1)
        const json = meta.includes(';base64')
          ? atob(payload)
          : decodeURIComponent(payload)
        return JSON.parse(json) as AnyMap
      }
      return await fetchJson(new URL(ref, bundleUrl).href)
    } catch {
      // A dev server that serves no maps, a CSP that blocks the fetch, a map
      // that is not JSON: all mean "no source for this pin", which the caller
      // already knows how to render.
      return null
    }
  })()
  mapCache.set(bundleUrl, task)
  return task
}

/** Test seam: drop memoised maps between cases. */
export function clearSourceMapCache(): void {
  mapCache.clear()
}

/** Resolve one bundled stack position to its original file. */
export async function resolveFrame(frame: BundledFrame): Promise<OriginalPosition | null> {
  const map = await loadMap(frame.url)
  if (!map) return null
  const line = frame.line - 1
  const column = frame.column - 1
  if (!isIndexMap(map)) return lookup(map, line, column)

  // An index map splits the bundle into sections, each with its own map and its
  // own coordinate origin. Find the last section that starts at or before the
  // position, then ask it in ITS coordinates.
  let chosen: IndexMap['sections'][number] | null = null
  for (const section of map.sections) {
    const { offset } = section
    if (offset.line < line || (offset.line === line && offset.column <= column)) {
      chosen = section
    }
  }
  if (!chosen) return null
  const localLine = line - chosen.offset.line
  const localColumn = localLine === 0 ? column - chosen.offset.column : column
  return lookup(chosen.map, localLine, localColumn)
}

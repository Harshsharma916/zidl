// One localStorage entry for everything the SDK remembers on this machine. The
// panel is a guest on somebody else's page, so it takes one key there rather
// than the eleven it used to scatter across the host's storage.
//
// Each feature still owns its own slice and its own validation: readSlice hands
// the raw value to the caller's coerce, so a slice written by an older build —
// or corrupted outright — costs that feature its state and nothing else.
//
// Storage throws in sandboxed hosts, so every access is guarded and the SDK
// degrades to defaults rather than throwing into the host page.

export const STORE_KEY = 'zidl'

export type SliceName =
  | 'ai'
  | 'aiRepo'
  | 'aiConsole'
  | 'bridgeToken'
  | 'bridgeSessions'
  | 'activeProject'
  | 'activeTeam'
  | 'ui'
  | 'sourceRoots'
  | 'theme'
  | 'migrated'

// Where each slice lived before the merge. Read once, then deleted — see fold().
// Slices added after the merge have no entry. The per-provider API keys (zidl.ai.key.*) are deliberately absent: a
// credential should not ride along in the blob every unrelated read parses.
const LEGACY_KEYS: Partial<Record<SliceName, string>> = {
  ai: 'zidl.ai',
  aiRepo: 'zidl.ai.repo',
  bridgeToken: 'zidl.bridge.token',
  bridgeSessions: 'zidl.bridge.sessions',
  activeProject: 'zidl.activeProject',
  activeTeam: 'zidl.activeTeam',
  ui: 'zidl.ui',
  sourceRoots: 'zidl.sourceRoots',
  theme: 'zidl.theme',
  migrated: 'zidl.migrated',
}

/** Slices that were stored as bare strings rather than JSON. */
const PLAIN: ReadonlySet<SliceName> = new Set(['aiRepo', 'bridgeToken', 'theme', 'migrated'])

type Blob = Record<string, unknown>

const MISSING = Symbol('missing')

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return MISSING
  }
}

function asBlob(raw: string): Blob {
  // MISSING is a symbol, so the object check also rejects unparseable JSON.
  const parsed = parseJson(raw)
  return parsed && typeof parsed === 'object' ? (parsed as Blob) : {}
}

function save(blob: Blob): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(blob))
  } catch {
    /* ignore blocked storage */
  }
}

/**
 * Carry state written by a pre-merge build into the blob, once. Runs only while
 * no blob exists, so a legacy key left behind by an older build still running on
 * this origin can never overwrite newer state.
 */
function fold(): Blob {
  const blob: Blob = {}
  for (const name of Object.keys(LEGACY_KEYS) as SliceName[]) {
    const raw = localStorage.getItem(LEGACY_KEYS[name]!)
    if (raw === null) continue
    if (PLAIN.has(name)) {
      blob[name] = raw
      continue
    }
    const parsed = parseJson(raw)
    // A slice that was already corrupt stays dropped: its owner defaults, as it
    // would have before the merge.
    if (parsed !== MISSING) blob[name] = parsed
  }
  if (Object.keys(blob).length === 0) return blob
  save(blob)
  for (const key of Object.values(LEGACY_KEYS)) localStorage.removeItem(key!)
  return blob
}

// Read through to storage every time, as the per-feature modules did: another
// tab (or the host page) can write this key, and a cached copy would serve
// state that is no longer there.
function load(): Blob {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    return raw === null ? fold() : asBlob(raw)
  } catch {
    return {}
  }
}

/** The slice's stored value, validated by its owner. */
export function readSlice<T>(name: SliceName, coerce: (raw: unknown) => T): T {
  return coerce(load()[name])
}

/** Replaces the slice outright; null or undefined drops it. */
export function writeSlice(name: SliceName, value: unknown): void {
  const blob = load()
  if (value === null || value === undefined) delete blob[name]
  else blob[name] = value
  save(blob)
}

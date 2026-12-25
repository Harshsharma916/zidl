// How a detected source file is SHOWN. What we store is the path React handed
// us — usually absolute (`/Users/you/code/shop/src/pages/Cart.tsx`), because
// that is what an editor deep link (`cursorUrl`) needs to resolve. None of that
// prefix means anything to the person reading a task: it is the machine the app
// was built on, repeated on every pin, pushing the part that identifies the
// component off the end of the line.
//
// So the display form starts at the repo (or package) folder — the first
// recognisable source root, plus the segment in front of it:
//
//   /Users/you/code/shop/src/pages/Cart.tsx  ->  shop/src/pages/Cart.tsx
//   /Users/you/code/mono/apps/web/src/App.tsx -> mono/apps/web/src/App.tsx
//   src/pages/Cart.tsx                        ->  src/pages/Cart.tsx
//
// This is presentation only. `Pin.detectedFile` keeps the full path.

// Directory names that mark the start of a project's source tree. Matched
// whole, so a home folder like `apps-backup` is not mistaken for a root.
const SOURCE_ROOTS = new Set([
  'src',
  'app',
  'apps',
  'pages',
  'packages',
  'components',
  'lib',
])

/** Segments to keep when no source root is recognisable — enough to identify a
 *  file without replaying someone's home directory. */
const FALLBACK_DEPTH = 3

/** Normalise a stored path to forward slashes with no scheme or leading `./`. */
function clean(file: string): string {
  return file
    .replace(/\\/g, '/')
    // Bundlers hand back scheme-prefixed paths (`webpack-internal:///./src/x`,
    // `file:///Users/...`); the scheme is noise either way.
    .replace(/^[a-zA-Z][\w.+-]*:\/{2,3}/, '')
    .replace(/^\.\//, '')
}

/**
 * A stored path split into the part that belongs to one machine and the part
 * that identifies the file on any of them.
 */
export interface SourceLocation {
  /** Everything above the repo folder — `/Users/alice/code`. '' when the stored
   *  path already started at the source root. */
  prefix: string
  /** The repo or package folder — `shop`. '' when there is nothing above the
   *  source root to name it. */
  repo: string
  /** From the source root down — `src/pages/Cart.tsx`. What a dev server can
   *  resolve against its own project root. */
  rel: string
}

/**
 * Split a detected path at its source root, so a path recorded on one machine
 * can be reopened on another.
 *
 * `prefix` is the only part that is about whose laptop this was; `repo` and
 * `rel` together are the file's portable identity. Rejoining a different
 * prefix onto them is what makes a teammate's pin openable here.
 *
 * Returns undefined when no source root is recognisable. displaySourcePath
 * falls back to the last three segments in that case, which is fine for reading
 * and unsafe to reopen from: a guessed cut rebases onto a path that does not
 * exist, and the editor opens nothing with no way to say why.
 */
export function splitSourceLocation(file?: string): SourceLocation | undefined {
  if (!file) return undefined
  const cleaned = clean(file)
  const parts = cleaned.split('/').filter(Boolean)
  const rootIdx = parts.findIndex((p) => SOURCE_ROOTS.has(p))
  if (rootIdx === -1) return undefined
  const rel = parts.slice(rootIdx).join('/')
  if (rootIdx === 0) return { prefix: '', repo: '', rel }
  const above = parts.slice(0, rootIdx - 1)
  // A posix path keeps its leading slash; `C:/…` has none to keep.
  const prefix = above.length ? `${cleaned.startsWith('/') ? '/' : ''}${above.join('/')}` : ''
  return { prefix, repo: parts[rootIdx - 1], rel }
}

/**
 * Shorten a detected source path for display. Returns undefined for a missing
 * path so callers can branch on it the way they branch on `detectedFile`.
 */
export function displaySourcePath(file?: string): string | undefined {
  if (!file) return undefined
  const cleaned = clean(file)
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.length === 0) return file

  const rootIdx = parts.findIndex((p) => SOURCE_ROOTS.has(p))
  // The segment before the root is the repo/package folder — the piece that
  // says WHICH project, which a monorepo needs and a single repo still reads
  // naturally.
  if (rootIdx > 0) return parts.slice(rootIdx - 1).join('/')
  // Already relative to the source root (build-time `data-inspector-*` stamps
  // look like this): nothing to trim.
  if (rootIdx === 0) return parts.join('/')
  return parts.slice(-FALLBACK_DEPTH).join('/')
}

/**
 * The same path split for rendering: the directory reads as context and the
 * filename as the subject, so a UI can ink them differently.
 * `dir` is '' when the path is a bare filename.
 */
export function splitSourcePath(file?: string): { dir: string; name: string } | undefined {
  const display = displaySourcePath(file)
  if (!display) return undefined
  const cut = display.lastIndexOf('/')
  return cut === -1
    ? { dir: '', name: display }
    : { dir: display.slice(0, cut + 1), name: display.slice(cut + 1) }
}

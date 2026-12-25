// Opening a file through the HOST APP'S dev server, for the case a protocol
// link cannot serve: a path that is repo-relative rather than absolute.
//
// Source maps do not all report the same thing. Turbopack names sources as
// `file:///Users/you/app/src/Cart.tsx`, which is openable anywhere; webpack
// names them `webpack://_N_E/./src/Cart.tsx`, which normalises to
// `src/Cart.tsx` — a real file, but only if you already know which directory it
// is relative to. The browser does not. The dev server does.
//
// Next's dev server exposes exactly that resolution:
//
//   GET /__nextjs_launch-editor?file=<path>&line1=<n>&column1=<n>
//
// It joins a relative path onto the project root, checks the file exists, and
// hands it to the `launch-editor` detector, which opens whichever editor is
// already running. That is strictly better than a protocol link when it is
// available — no scheme to register, no editor to pick, no OS prompt — and it
// is available only in dev, which is the only place a pin resolves to source
// at all.
//
// The request is relative, so it goes to the page's own origin: the app, not
// wherever the SDK bundle was served from.

export type LaunchOutcome =
  /** The dev server opened it. */
  | 'opened'
  /** No such endpoint here — not a Next dev server, or a production build. */
  | 'unavailable'
  /** Endpoint answered, but the path does not exist on disk from its root. */
  | 'not-found'
  /** It tried and failed; the reason is in the dev server's own console. */
  | 'error'

export async function launchViaDevServer(
  file: string,
  line?: number,
  column?: number,
  fetchImpl: typeof fetch = fetch,
): Promise<LaunchOutcome> {
  const params = new URLSearchParams({ file })
  // Next 15/16 spell these `line1`/`column1` (1-based, as stack traces report).
  if (line != null) params.set('line1', String(line))
  if (column != null) params.set('column1', String(column))

  let res: Response
  try {
    res = await fetchImpl(`/__nextjs_launch-editor?${params}`)
  } catch {
    return 'unavailable'
  }

  if (res.status === 204) return 'opened'
  // A 404 is ambiguous: the endpoint reports it for a file it cannot find, and
  // an app with no such endpoint reports it by rendering its own 404 PAGE. The
  // page is HTML; the endpoint's is empty, so the content type separates them.
  if (res.status === 404) {
    return res.headers.get('content-type')?.includes('text/html') ? 'unavailable' : 'not-found'
  }
  if (res.status === 400) return 'unavailable'
  return 'error'
}

/** What to tell the tester, in terms of what they can do about it. */
export function launchFailureMessage(outcome: LaunchOutcome, path: string): string {
  switch (outcome) {
    case 'unavailable':
      return `${path} was recorded relative to the repo, so opening it needs the dev server to say where the repo is — and this page is not being served by one that offers that. Copy the path from the task's edit view instead.`
    case 'not-found':
      return `The dev server could not find ${path} under its project root. The file may have moved or been renamed since this task was pinned.`
    default:
      return `The dev server failed to launch an editor for ${path}. Its own console will say why.`
  }
}

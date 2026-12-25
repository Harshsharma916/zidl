// Deep links that open a pinned file in a desktop editor.
//
// The browser cannot tell us which editor is installed — there is no API for
// "do you handle cursor://", and a failed protocol navigation is silent by
// design. So this offers the choice instead of guessing: one button that uses
// the editor you last picked, and a menu to change it. The choice is persisted,
// so the guess is wrong at most once.
//
// Every editor here is a VS Code derivative and shares its URL handler:
//
//   <scheme>://file<absolute path>:<line>:<column>
//
// The path is appended so that the URI's `path` component IS the file path —
// `vscode://file/Users/you/app.tsx` parses as authority `file`, path
// `/Users/you/app.tsx`. A Windows path (`c:/proj/app.tsx`) has no leading
// slash, so one is added, matching the form in VS Code's own docs.

export type EditorId = 'vscode' | 'cursor' | 'windsurf' | 'vscode-insiders'

export interface Editor {
  id: EditorId
  name: string
  scheme: string
}

export const EDITORS: readonly Editor[] = [
  { id: 'vscode', name: 'VS Code', scheme: 'vscode' },
  { id: 'cursor', name: 'Cursor', scheme: 'cursor' },
  { id: 'windsurf', name: 'Windsurf', scheme: 'windsurf' },
  { id: 'vscode-insiders', name: 'VS Code Insiders', scheme: 'vscode-insiders' },
]

/** The most widely installed of the four — wrong for some, and one click to fix. */
export const DEFAULT_EDITOR: EditorId = 'vscode'

export function editorById(id: EditorId): Editor {
  return EDITORS.find((e) => e.id === id) ?? EDITORS[0]
}

/**
 * Whether a detected path can address a file on the developer's disk.
 *
 * Relative paths (what build-time `data-inspector-*` stamps produce) name a
 * file inside a repo whose location on the reader's machine we do not know, so
 * no deep link can be built from one.
 */
export function isAbsoluteSourcePath(file?: string): boolean {
  if (!file) return false
  return file.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(file)
}

/**
 * Build an editor deep link, or undefined when the stored path cannot support
 * one — the caller uses that to explain the gap rather than offer a dead link.
 */
export function editorUrl(
  editor: EditorId,
  file?: string,
  line?: number,
  column?: number,
): string | undefined {
  if (!isAbsoluteSourcePath(file)) return undefined
  const path = (file as string).replace(/\\/g, '/')
  let url = `${editorById(editor).scheme}://file${path.startsWith('/') ? '' : '/'}${path}`
  if (line != null) url += `:${line}`
  if (line != null && column != null) url += `:${column}`
  return url
}

/**
 * Hand the URL to the OS. An unregistered scheme is a no-op in every browser
 * (the navigation is abandoned before it starts), which is why the editor menu
 * exists — nothing happening IS the failure mode.
 */
export function openInEditor(url: string, win: Window = window): void {
  try {
    win.location.href = url
  } catch {
    /* a host page that blocks top-level navigation; nothing to recover */
  }
}

/**
 * What kind of thing a task is.
 *
 * The three built-ins are constants, never rows: every team means the same
 * thing by "bug", and storing them per team would let three teams drift into
 * three different reds for it. Custom labels ARE per team, because what a team
 * calls its own work is the team's business.
 */
export interface Label {
  id: string
  name: string
  color: string
}

export const BUILTIN_LABELS: readonly Label[] = [
  { id: 'bug', name: 'Bug', color: '#ff4d4f' },
  { id: 'feature', name: 'Feature', color: '#52c41a' },
  { id: 'design', name: 'Design', color: '#9254de' },
]

/** What the toolbar pin tool files, and what an unlabelled task reads as. */
export const DEFAULT_LABEL_ID = 'bug'

/** Grey: the colour of "this label came from somewhere I cannot see". */
export const UNKNOWN_LABEL_COLOR = '#8c8c8c'

export function isBuiltinLabelId(id: string): boolean {
  return BUILTIN_LABELS.some((l) => l.id === id)
}

/**
 * Resolve a label id against the built-ins and a team's custom labels.
 *
 * Built-ins are checked first, so a custom label cannot shadow one. An id
 * matching neither resolves to a grey label named by the raw id rather than to
 * null — see the test for why.
 */
export function resolveLabel(id: string | undefined, custom: readonly Label[]): Label {
  const wanted = id ?? DEFAULT_LABEL_ID
  const builtin = BUILTIN_LABELS.find((l) => l.id === wanted)
  if (builtin) return builtin
  const own = custom.find((l) => l.id === wanted)
  if (own) return own
  return { id: wanted, name: wanted, color: UNKNOWN_LABEL_COLOR }
}

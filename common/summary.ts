import type { Note, Session, Severity, Task, TourStep } from './session'
import { displaySourcePath } from './sourcePath'

export interface SourceLink {
  file: string
  line?: number
  cursorUrl?: string
}

export interface RouteSummary {
  route: string
  tasks: Task[]
  openCount: number
  fixedCount: number
  /**
   * Live annotation scenes drawn on this route.
   *
   * Counted, not carried: a scene is a blob of Excalidraw elements that means
   * nothing read as text, and the summary's job is to say where the work
   * happened. A route can have drawings and no tasks — someone marked a screen
   * up without filing anything — so those routes appear here too.
   */
  drawingCount: number
  bySeverity: Record<Severity, number>
}

export interface Summary {
  title: string
  target: string
  totalTasks: number
  openTasks: number
  fixedTasks: number
  totalDrawings: number
  routes: RouteSummary[]
  notes: Note[]
  tour: TourStep[]
  sourceLinks: SourceLink[]
}

function emptySeverity(): Record<Severity, number> {
  return { low: 0, med: 0, high: 0, critical: 0 }
}

function emptyRoute(route: string): RouteSummary {
  return {
    route,
    tasks: [],
    openCount: 0,
    fixedCount: 0,
    drawingCount: 0,
    bySeverity: emptySeverity(),
  }
}

/**
 * The host the work was done against — `http://localhost:4173/` reads back as
 * `localhost:4173`. Used to name a summary when no project does.
 */
function hostOf(target: string): string {
  return target
    .replace(/^[a-zA-Z][\w.+-]*:\/{2}/, '')
    .replace(/\/+$/, '')
}

/**
 * What this summary is *of*.
 *
 * Not `session.title`: naming a session was part of sharing one, and projects
 * replaced that — nothing has set the field since, so every summary would be
 * headed "Untitled session". The name comes from the project the work is filed
 * under, and falls back to the host it was done against, which is the one
 * thing about a run that is always known.
 */
function summaryTitle(session: Session, projectName?: string): string {
  return projectName?.trim() || hostOf(session.target) || 'Untitled'
}

/**
 * @param projectName the active project's name, when there is one.
 */
export function generateSummary(session: Session, projectName?: string): Summary {
  // Read once, defensively: a session published before the task rename carries
  // `bugs` and no `tasks` at all, and there is no migration by design (D7). The
  // summary of a shape we cannot read is an empty one, never a throw — the SDK
  // renders inside someone else's app.
  const tasks = session.tasks ?? []
  // A tombstoned drawing is a deleted one (see `Drawing.deletedAt`). The live
  // session snapshot already filters these, but a published session read back
  // from the board may still carry them.
  const drawings = (session.drawings ?? []).filter((d) => !d.deletedAt)
  const byRoute = new Map<string, RouteSummary>()
  // Preserve first-seen route order.
  for (const task of tasks) {
    let rs = byRoute.get(task.route)
    if (!rs) {
      rs = emptyRoute(task.route)
      byRoute.set(task.route, rs)
    }
    rs.tasks.push(task)
    rs.bySeverity[task.severity] += 1
    if (task.status === 'fixed') rs.fixedCount += 1
    else rs.openCount += 1
  }

  // Drawings second, so routes that only carry annotations sort after the ones
  // that carry tasks — tasks are what a reader came for.
  for (const drawing of drawings) {
    let rs = byRoute.get(drawing.route)
    if (!rs) {
      rs = emptyRoute(drawing.route)
      byRoute.set(drawing.route, rs)
    }
    rs.drawingCount += 1
  }

  const seen = new Set<string>()
  const sourceLinks: SourceLink[] = []
  for (const task of tasks) {
    const file = task.pin?.detectedFile
    if (!file) continue
    const key = `${file}:${task.pin?.detectedLine ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    sourceLinks.push({ file, line: task.pin?.detectedLine, cursorUrl: task.pin?.cursorUrl })
  }

  const fixedTasks = tasks.filter((t) => t.status === 'fixed').length

  return {
    title: summaryTitle(session, projectName),
    target: session.target,
    totalTasks: tasks.length,
    openTasks: tasks.length - fixedTasks,
    fixedTasks,
    totalDrawings: drawings.length,
    routes: [...byRoute.values()],
    notes: session.notes,
    tour: session.tour,
    sourceLinks,
  }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function routeHeading(r: RouteSummary): string {
  const parts: string[] = []
  if (r.tasks.length) parts.push(`${r.tasks.length} task(s), ${r.openCount} open`)
  if (r.drawingCount) parts.push(plural(r.drawingCount, 'drawing'))
  return parts.length ? `## ${r.route} — ${parts.join(', ')}` : `## ${r.route}`
}

export function summaryToMarkdown(summary: Summary): string {
  const lines: string[] = []
  lines.push(`# ${summary.title}`)
  lines.push('')
  lines.push(`**Target:** ${summary.target}`)
  lines.push(`**Tasks:** ${summary.totalTasks} (${summary.openTasks} open, ${summary.fixedTasks} fixed)`)
  if (summary.totalDrawings) lines.push(`**Drawings:** ${summary.totalDrawings}`)
  lines.push('')

  for (const r of summary.routes) {
    lines.push(routeHeading(r))
    for (const t of r.tasks) {
      const mark = t.status === 'fixed' ? '~~' : ''
      // The short, repo-relative form, matching what the panel shows. The full
      // path stays on the pin; a summary is for reading.
      const shown = displaySourcePath(t.pin?.detectedFile)
      const src = shown
        ? ` (\`${shown}${t.pin?.detectedLine != null ? `:${t.pin.detectedLine}` : ''}\`)`
        : ''
      lines.push(`- [${t.severity}] ${mark}${t.title || 'Untitled'}${mark}${src}`)
    }
    if (!r.tasks.length && r.drawingCount) {
      lines.push(`- ${plural(r.drawingCount, 'drawing')}, no tasks filed`)
    }
    lines.push('')
  }

  if (summary.notes.length) {
    lines.push('## Notes')
    for (const n of summary.notes) {
      const scope = n.scope === 'route' ? (n.route ?? '') : 'session'
      lines.push(`- (${scope}) ${n.text}`)
    }
    lines.push('')
  }

  if (summary.sourceLinks.length) {
    lines.push('## Files')
    for (const l of summary.sourceLinks) {
      const shown = displaySourcePath(l.file) ?? l.file
      lines.push(`- \`${shown}${l.line != null ? `:${l.line}` : ''}\``)
    }
    lines.push('')
  }

  return lines.join('\n')
}

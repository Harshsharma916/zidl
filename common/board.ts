import type { Comment, Drawing, Note, PinComment, Session, Task } from './session'

/**
 * The team board: one shared set of pins, notes and annotations per project,
 * readable and writable by anyone holding the project's zidl key.
 *
 * ## The one rule
 *
 * **The receiver applies what it receives.** On an id collision the incoming
 * item wins — in both directions:
 *
 *   pull    incoming = the board        → the board wins over local
 *   publish incoming = your edits       → your version wins on the board
 *
 * Nothing compares timestamps across machines. Two laptops with skewed clocks
 * would otherwise silently pick the wrong winner, and there is no authority to
 * arbitrate: the board is written by whoever publishes, not by a server clock.
 * "Last action wins" is both simpler and the behaviour a shared board implies.
 *
 * That rule is only safe because **publish sends just the items you changed**,
 * never your whole local set. Re-asserting everything you merely *hold* would
 * overwrite a teammate's newer edit to a task you never touched, quietly undoing
 * their work every time you published an unrelated pin. See `takeDirty` in
 * `shared/store.ts` for how the changed set is tracked.
 *
 * ## Deletes
 *
 * A delete is a `deletedAt` stamp, not a missing row — see `Task.deletedAt`. The
 * board KEEPS tombstones so a client that has been offline still learns about
 * the deletion on its next pull; a client DROPS them, because locally there is
 * nothing left to represent.
 */

/** Anything the board syncs: identified, and deletable by tombstone. */
interface Item {
  id: string
  deletedAt?: number
}

/** The subset of a session the board syncs. Steps ride inside their task. */
export interface BoardPatch {
  tasks?: Task[]
  notes?: Note[]
  drawings?: Drawing[]
  pinComments?: PinComment[]
}

/**
 * Drawings are matched by SURFACE, not by id.
 *
 * A drawing's id is minted locally (`newId()` in the store) the first time
 * someone annotates a surface, so two people annotating the same route mint
 * different ids for the same logical thing. Keyed by id they would land as two
 * rows, and `getDrawing` returns the first match — so one person's annotations
 * would simply never render.
 */
// Shared with the drawing queue, so a surface has exactly one key format.
export function drawingKey(d: { route: string; viewContext?: string }): string {
  return `${d.route}\u0000${d.viewContext ?? ''}`
}

/** A queued drawing's primary key: its surface, scoped to the board it belongs to. */
export function queueKey(projectId: string, surface: string): string {
  return `${projectId}\u0000${surface}`
}

function elementId(el: unknown, index: number, side: 'base' | 'incoming'): string {
  const id = (el as { id?: unknown } | null)?.id
  // An element with no id cannot be matched across the two lists at all, so its
  // key is scoped to its own side. A shared positional key made base[0] and
  // incoming[0] collide and silently dropped one of the two strokes.
  return typeof id === 'string' ? id : `__anon_${side}_${index}`
}

function elementVersion(el: unknown): number {
  const v = (el as { version?: unknown } | null)?.version
  return typeof v === 'number' ? v : -1
}

function elementNonce(el: unknown): number {
  const n = (el as { versionNonce?: unknown } | null)?.versionNonce
  return typeof n === 'number' ? n : 0
}

/**
 * Whether `incoming` should replace `base` for the same element id.
 *
 * This is Excalidraw's own reconciliation rule: the higher `version` wins, and
 * on a tie the lower `versionNonce` does.
 *
 * `version` is the one cross-machine comparison this file permits. Everything
 * else here refuses to compare across machines because wall-clock skew makes it
 * meaningless — but `version` is not a clock. It is a monotone counter of edits
 * to ONE element, so a higher value genuinely means "more edits happened to
 * this object", regardless of whose laptop they happened on.
 *
 * Consulting it is not optional. Dirty tracking for drawings is per SURFACE, so
 * a publish re-asserts every element on that surface — including ones the
 * publisher never touched and holds only a stale copy of. Under blind
 * incoming-wins that undid a teammate's work, most visibly an erasure: those
 * are soft-deletes (`isDeleted` plus a bumped version), so a stale live copy
 * would overwrite the deletion and the strokes would come back for everyone.
 */
function incomingWins(base: unknown, incoming: unknown): boolean {
  const bv = elementVersion(base)
  const iv = elementVersion(incoming)
  if (iv !== bv) return iv > bv
  return elementNonce(incoming) < elementNonce(base)
}

/**
 * Union two element lists by element id, incoming winning on a collision.
 *
 * Whole-scene replacement is wrong for a shared surface: two people drawing on
 * the same route would overwrite each other's strokes wholesale, and the last
 * to publish would erase the other. Elements are independent objects with
 * stable ids, so they merge cleanly.
 *
 * Erased strokes survive this: Excalidraw soft-deletes, keeping the element
 * with `isDeleted: true` and a bumped version, so the deletion travels as an
 * ordinary element update rather than an absence.
 */
export function mergeElements(base: unknown[], incoming: unknown[]): unknown[] {
  const byId = new Map<string, unknown>()
  base.forEach((el, i) => byId.set(elementId(el, i, 'base'), el))
  incoming.forEach((el, i) => {
    const key = elementId(el, i, 'incoming')
    const existing = byId.get(key)
    if (existing === undefined || incomingWins(existing, el)) byId.set(key, el)
  })
  return [...byId.values()]
}

/**
 * Merge one surface's drawing into another: incoming appState and metadata,
 * union of elements, and the EXISTING row's id so local identity stays stable.
 */
export function mergeDrawing(existing: Drawing, incoming: Drawing): Drawing {
  return {
    ...existing,
    ...incoming,
    id: existing.id,
    deletedAt: undefined,
    scene: {
      ...incoming.scene,
      elements: mergeElements(existing.scene?.elements ?? [], incoming.scene?.elements ?? []),
    },
  }
}

function applyDrawings(
  base: Drawing[] | undefined,
  incoming: Drawing[] | undefined,
  keep: Keep,
): Drawing[] {
  const byKey = new Map<string, Drawing>()
  for (const d of base ?? []) byKey.set(drawingKey(d), d)
  for (const inc of incoming ?? []) {
    const key = drawingKey(inc)
    const existing = byKey.get(key)
    // A tombstoned surface is cleared outright — it is not a per-element edit.
    if (inc.deletedAt) {
      byKey.set(key, existing ? { ...existing, ...inc } : inc)
      continue
    }
    byKey.set(key, existing && !existing.deletedAt ? mergeDrawing(existing, inc) : inc)
  }
  const merged = [...byKey.values()]
  return keep === 'live' ? merged.filter((d) => !d.deletedAt) : merged
}

/**
 * The one exception to "incoming wins": a task's comments accumulate.
 *
 * Two testers commenting on the same task between publishes each send a whole
 * task, so a blind replace would drop one thread. Ids are minted per comment,
 * so unioning them is unambiguous — and a comment is append-only, so there is
 * no edit to lose by keeping both.
 */
function mergeComments(base?: Comment[], incoming?: Comment[]): Comment[] | undefined {
  if (!base?.length) return incoming
  if (!incoming?.length) return base
  const byId = new Map(base.map((c) => [c.id, c]))
  for (const c of incoming) byId.set(c.id, c)
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt)
}

function mergeTask(base: Task | undefined, incoming: Task): Task {
  if (!base) return incoming
  const comments = mergeComments(base.comments, incoming.comments)
  return comments ? { ...incoming, comments } : incoming
}

/** A pin comment collision keeps both sides' replies, like a task's comments. */
function applyPinComments(
  base: PinComment[] | undefined,
  incoming: PinComment[] | undefined,
  keep: Keep,
): PinComment[] {
  const rows = base ?? []
  if (!incoming?.length) {
    return keep === 'live' ? rows.filter((c) => !c.deletedAt) : rows
  }
  const byId = new Map<string, PinComment>()
  for (const c of rows) byId.set(c.id, c)
  for (const c of incoming) {
    const prev = byId.get(c.id)
    const replies = prev ? mergeComments(prev.replies, c.replies) : c.replies
    byId.set(c.id, replies ? { ...c, replies } : c)
  }
  const merged = [...byId.values()]
  return keep === 'live' ? merged.filter((c) => !c.deletedAt) : merged
}

/**
 * `keep` decides what a tombstone means to this receiver:
 *   'tombstones' — the board: retain them, so they can propagate onward
 *   'live'       — a client: drop them, leaving nothing behind
 */
type Keep = 'tombstones' | 'live'

/**
 * `base` is optional because it arrives straight off Mongo, unvalidated: a board
 * document written by the pre-rename build has `bugs` and no `tasks`, so the
 * collection this is asked to merge into simply is not there. Treating that as
 * empty degrades — the publish lands and the board is rebuilt in the new shape.
 * Iterating it directly threw "base is not iterable", which surfaced as a 500
 * that wedged publishing for that project for good.
 */
function applyCollection<T extends Item>(
  base: T[] | undefined,
  incoming: T[] | undefined,
  keep: Keep,
): T[] {
  const rows = base ?? []
  if (!incoming?.length) {
    return keep === 'live' ? rows.filter((i) => !i.deletedAt) : rows
  }
  const byId = new Map<string, T>()
  for (const item of rows) byId.set(item.id, item)
  // Incoming wins on collision — see the rule at the top of this file.
  for (const item of incoming) byId.set(item.id, item)
  const merged = [...byId.values()]
  return keep === 'live' ? merged.filter((i) => !i.deletedAt) : merged
}

/** applyCollection, but a task collision keeps both sides' comments. */
function applyTasks(
  base: Task[] | undefined,
  incoming: Task[] | undefined,
  keep: Keep,
): Task[] {
  const rows = base ?? []
  if (!incoming?.length) {
    return keep === 'live' ? rows.filter((t) => !t.deletedAt) : rows
  }
  const byId = new Map<string, Task>()
  for (const task of rows) byId.set(task.id, task)
  for (const task of incoming) byId.set(task.id, mergeTask(byId.get(task.id), task))
  const merged = [...byId.values()]
  return keep === 'live' ? merged.filter((t) => !t.deletedAt) : merged
}

/**
 * Apply `incoming` over `base`, returning the merged board.
 *
 * Used by BOTH sides — the server when a client publishes, and the client when
 * it pulls — so the rule is written once and cannot drift between them.
 */
export function applyPatch(base: Session, incoming: BoardPatch, keep: Keep): Session {
  return {
    ...base,
    tasks: applyTasks(base.tasks, incoming.tasks, keep),
    notes: applyCollection(base.notes, incoming.notes, keep),
    drawings: applyDrawings(base.drawings, incoming.drawings, keep),
    pinComments: applyPinComments(base.pinComments, incoming.pinComments, keep),
    updatedAt: Date.now(),
  }
}

/** The board's view: keeps tombstones so deletes keep travelling. */
export function applyToBoard(board: Session, incoming: BoardPatch): Session {
  return applyPatch(board, incoming, 'tombstones')
}

/** A client's view: tombstones are removed outright. */
export function applyToLocal(local: Session, incoming: BoardPatch): Session {
  return applyPatch(local, incoming, 'live')
}

/**
 * The live rows of a board just pulled from the server.
 *
 * The board keeps tombstones so a delete keeps travelling to clients that still
 * hold the row; a client rendering that board has to drop them, or a deleted
 * task is back on the next reload.
 */
export function liveBoard(board: Session): Session {
  return {
    ...board,
    tasks: (board.tasks ?? []).filter((t) => !t.deletedAt),
    notes: (board.notes ?? []).filter((n) => !n.deletedAt),
    drawings: (board.drawings ?? []).filter((d) => !d.deletedAt),
    pinComments: (board.pinComments ?? []).filter((c) => !c.deletedAt),
  }
}

/**
 * A fingerprint of a scene's ANNOTATION content, ignoring viewport state.
 *
 * Excalidraw's `onChange` is a change stream, not an edit stream: it fires on
 * mount, on `loadScene`, and on pure viewport churn — and the overlay re-pins
 * `appState.scrollX/scrollY` on every host scroll, so simply scrolling the page
 * emits changes forever. Treating any of those as an edit queued a drawing for
 * publish on every reload and echoed pulled drawings straight back at the team.
 *
 * `version` is Excalidraw's own edit counter, bumped when an element actually
 * changes, so id+version over the element list is both cheap and exact.
 */
export function sceneFingerprint(scene: { elements?: unknown[] } | null | undefined): string {
  const elements = scene?.elements
  if (!Array.isArray(elements)) return ''
  return elements
    .map((el) => {
      const e = el as { id?: unknown; version?: unknown; isDeleted?: unknown }
      return `${String(e.id)}:${String(e.version)}:${e.isDeleted ? 1 : 0}`
    })
    .join(',')
}

/** Whether a patch carries anything at all — publish is skipped when it doesn't. */
export function isEmptyPatch(p: BoardPatch): boolean {
  return !p.tasks?.length && !p.notes?.length && !p.drawings?.length && !p.pinComments?.length
}

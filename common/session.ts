import { newId } from './id'
import type { Label } from './labels'

export const SCHEMA_VERSION = 2

export type Severity = 'low' | 'med' | 'high' | 'critical'
export type TaskStatus = 'open' | 'fixed'

// Minimal Excalidraw scene shape; refined in Phase 3 when Excalidraw lands.
export interface ExcalidrawScene {
  elements: unknown[]
  appState?: Record<string, unknown>
  files?: Record<string, unknown>
}

export interface Pin {
  // Human/Playwright-facing locator. Only a valid CSS selector when
  // `locatorMethod` is 'css' — use `cssPath` to re-find the element.
  locator: string
  locatorMethod: string
  // A querySelector-resolvable path to the pinned element, verified at capture
  // to resolve back to it. This is what anchoring uses. Optional: absent on
  // pins captured before it existed, and when no unique path could be built.
  cssPath?: string
  xNorm: number
  yNorm: number
  captureW: number
  captureH: number
  // Host scroll offset at capture. Combined with xNorm/yNorm it recovers the
  // pin's document position, so the marker tracks host content as the page
  // scrolls (optional: absent on pins captured before this was recorded).
  scrollX?: number
  scrollY?: number
  // Click position within the resolved host element, as a fraction of the
  // element's box. Lets the marker re-anchor to the live element (via `locator`)
  // so it tracks the component through nested-container scroll and reflow — not
  // just window scroll. Optional: absent on pins captured before this existed.
  offsetXNorm?: number
  offsetYNorm?: number
  // The host surface this pin belongs to: '' (or absent, on pins captured
  // before this existed) for the base page, otherwise a signature of the modal
  // that was open. The marker renders only while this context is current, so a
  // pin never floats over an unrelated modal on the same route.
  viewContext?: string
  componentName?: string
  detectedFile?: string
  detectedLine?: number
  columnNumber?: number
  detectionMethod?: string
  cursorUrl?: string
  /**
   * The full href this pin was placed on, query values and all.
   *
   * `Task.route` keeps only param names (see getRoute), so it can identify the
   * screen but never the record. Navigation needs both. Optional: pins captured
   * before this existed fall back to the route's pathname.
   *
   * For navigation only — never rendered. Query values carry ids and tokens.
   */
  pinnedUrl?: string
  commit?: string
}

export type StepKind = 'click' | 'input' | 'select' | 'key' | 'navigate' | 'view'

// One recorded action on the way to a task. Lives in a local rolling buffer
// (never published) until the tester attaches a subset to a task, which is the
// copy that gets published.
export interface Step {
  id: string
  /** Epoch ms. The ordering key, including across tabs. */
  t: number
  /** Per-tab id from sessionStorage; rendered as "Tab 1", "Tab 2". */
  tabId: string
  kind: StepKind
  /** The sentence the panel shows: "Clicked Buy now". */
  label: string
  /** Playwright syntax, for the exported test. Absent when nothing resolved. */
  locator?: string
  locatorMethod?: string
  /** querySelector-resolvable path — the only form a future player can use. */
  cssPath?: string
  /** Typed text, or the chosen option's visible label. Never a password. */
  value?: string
  /** 'Enter' | 'Escape', for kind === 'key'. */
  key?: string
  /** Full href at the time, so a navigate step is a real deep link. */
  url: string
  /** Route key, the same shape as `Task.route`. */
  route: string
  /** Modal signature, '' for the base page. Same values `Pin.viewContext` uses. */
  viewContext: string
}

/** One message on a task's thread. Appended, never edited. */
export interface Comment {
  id: string
  text: string
  /** userId of the author, from the self-declared "I am". Absent with no team. */
  authorId?: string
  /** Denormalized like `Task.assigneeName`, so a comment always names someone. */
  authorName?: string
  /** Team member ids @-mentioned in `text`. Absent when none. */
  mentionIds?: string[]
  createdAt: number
}

/**
 * A Figma-style comment pinned to a host element. Lighter than a task: no
 * title, severity or assignee — just a thread that can be resolved.
 */
export interface PinComment {
  id: string
  route: string
  pin: Pin
  text: string
  authorId?: string
  authorName?: string
  mentionIds?: string[]
  /** Oldest first. Unioned by id on merge, like `Task.comments`. */
  replies?: Comment[]
  resolvedAt?: number
  createdAt: number
  updatedAt: number
  /** Tombstone — see `Task.deletedAt`. */
  deletedAt?: number
}

export interface Task {
  id: string
  route: string
  title: string
  description: string
  severity: Severity
  status: TaskStatus
  /**
   * Label id: a built-in from `shared/labels.ts`, or a custom label on the
   * owning team. Absent means the default — see `resolveLabel`.
   */
  label?: string
  /** userId of the assignee. Absent when no team was reachable. */
  assigneeId?: string
  /**
   * The assignee's display name at save time.
   *
   * Denormalized so a task still names a person when the team list cannot be
   * resolved — no key, an unreachable server, a member since removed. Without
   * it those tasks render a raw usr_ id.
   */
  assigneeName?: string
  /** userId of whoever filed it, from the self-declared "I am". */
  reporterId?: string
  pin?: Pin
  drawingRef?: { drawingId: string; elementIds?: string[] }
  // Optional screenshot attached to the task, as a base64 data URL.
  image?: string
  // The confirmed subset of the local step buffer: how the tester reached this
  // task. Optional — tasks recorded before step recording existed read back
  // unchanged. Published like any other task field.
  steps?: Step[]
  /**
   * The task's thread, oldest first. Optional: tasks filed before comments
   * existed read back unchanged. Unioned by id on merge, not replaced — see
   * `mergeTask` in `shared/board.ts`.
   */
  comments?: Comment[]
  createdAt: number
  updatedAt: number
  /**
   * Tombstone. Set instead of dropping the row so a delete can travel to the
   * team board and on to teammates who already pulled this task — a row that
   * simply vanished locally is indistinguishable from one you never had, so the
   * board could never shrink. See `shared/board.ts`.
   */
  deletedAt?: number
}

export interface Note {
  id: string
  scope: 'route' | 'session'
  route?: string
  text: string
  drawingRef?: { drawingId: string; elementIds?: string[] }
  createdAt: number
  /** Tombstone — see `Task.deletedAt`. */
  deletedAt?: number
}

export interface Drawing {
  id: string
  route: string
  // Scenes are scoped per host surface, not just per route: annotations drawn
  // on the base page must not stay on screen once a modal opens over it, and
  // vice-versa. Absent on drawings saved before this existed = base page.
  viewContext?: string
  scene: ExcalidrawScene
  captureW: number
  captureH: number
  /** Tombstone — see `Task.deletedAt`. */
  deletedAt?: number
}

export interface TourStep {
  id: string
  route: string
  label?: string
  ref?: { kind: 'task' | 'note'; id: string }
}

export interface Session {
  id: string
  title: string
  target: string
  targetKind: 'localhost' | 'public'
  schemaVersion: number
  createdAt: number
  updatedAt: number
  tasks: Task[]
  notes: Note[]
  drawings: Drawing[]
  /** Optional: boards saved before comments existed read back unchanged. */
  pinComments?: PinComment[]
  tour: TourStep[]
  /**
   * The owning team's custom labels at publish time.
   *
   * Carried on the session so a custom label's colour and name survive a reader
   * that cannot reach the team — otherwise every one renders grey. Built-ins are
   * omitted: every build has them as constants. Write-once at publish; drift
   * from the team's live set is accepted, because a publish records a moment.
   */
  labels?: Label[]
}

export function createSession(opts: {
  target: string
  targetKind: 'localhost' | 'public'
  title?: string
}): Session {
  const now = Date.now()
  return {
    id: newId(),
    title: opts.title ?? 'Untitled session',
    target: opts.target,
    targetKind: opts.targetKind,
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    tasks: [],
    notes: [],
    drawings: [],
    tour: [],
  }
}

export function createTask(opts: {
  route: string
  title?: string
  description?: string
  severity?: Severity
  status?: TaskStatus
  pin?: Pin
}): Task {
  const now = Date.now()
  return {
    id: newId(),
    route: opts.route,
    title: opts.title ?? '',
    description: opts.description ?? '',
    severity: opts.severity ?? 'med',
    status: opts.status ?? 'open',
    pin: opts.pin,
    createdAt: now,
    updatedAt: now,
  }
}

export function createNote(opts: {
  scope: 'route' | 'session'
  route?: string
  text: string
}): Note {
  return {
    id: newId(),
    scope: opts.scope,
    route: opts.route,
    text: opts.text,
    createdAt: Date.now(),
  }
}

export function createPinComment(opts: {
  route: string
  pin: Pin
  text: string
  authorId?: string
  authorName?: string
  mentionIds?: string[]
}): PinComment {
  const now = Date.now()
  return {
    id: newId(),
    route: opts.route,
    pin: opts.pin,
    text: opts.text,
    ...(opts.authorId ? { authorId: opts.authorId } : {}),
    ...(opts.authorName ? { authorName: opts.authorName } : {}),
    ...(opts.mentionIds?.length ? { mentionIds: opts.mentionIds } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

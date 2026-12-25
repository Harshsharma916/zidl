// Synchronous persistence for the overlay's UI chrome: panel open/tab, draw-mode
// toggles, and the Excalidraw toolbar's placement. localStorage rather than the
// IndexedDB store because the read has to land before first paint — an async
// read makes the panel and toolbar visibly snap into place after mount.
//
// Storage can throw in sandboxed host contexts, so every access is guarded: the
// SDK degrades to defaults and never throws into the host page. Values are
// validated field by field, so one corrupt entry can't discard the rest.

import {
  DEFAULT_EDITOR,
  EDITORS,
  type EditorId,
} from '@/components/DevScribePanel/modules/Tasks/utils/editorLink'

import { readSlice, writeSlice } from '@/utils/store'

export interface ToolbarState {
  x: number
  y: number
  docked: boolean
  dockTop: number
}

// Placement + collapsed state of Excalidraw's selected-shape properties panel.
// Persisted so a dragged/collapsed panel keeps its layout across re-renders and
// reloads (the panel is re-created on every selection change).
export interface PanelState {
  x: number
  y: number
  collapsed: boolean
}

/**
 * Whether a step recording is in progress. Persisted because the step buffer
 * survives a reload: if the recorder came back idle, the steps captured before
 * the reload could never be attached to a task — the recording has to survive
 * with them. Testers reload constantly mid-hunt.
 */
export type RecorderPhase = 'idle' | 'recording' | 'paused'

/** How the Pin tool marks an element: a dot where you clicked, or the element's outline. */
export type PinStyle = 'marker' | 'select'

export interface UiState {
  v: 1
  open: boolean
  // Collapsed to the right-edge icon rail (only meaningful while open).
  collapsed: boolean
  // The launcher button parked off the right edge (only meaningful while closed).
  // Persisted because tucking it is a deliberate "get out of my way" — having it
  // spring back on every reload would defeat the point on a page being reloaded
  // constantly, which is exactly when a tester tucks it.
  tucked: boolean
  tab: 'tasks' | 'comments' | 'notes'
  /** Tasks/Notes drawer over the chat. Null until the panel decides for itself. */
  drawer: boolean | null
  /** Which task the chat is about. */
  activeTaskId: string | null
  drawing: boolean
  interacting: boolean
  hidden: boolean
  recorder: RecorderPhase
  /**
   * The changed-files list folded to its header, and the height it was last
   * dragged to. Both are remembered because the list sits between the thread
   * and the composer: how much room it may take is a standing preference
   * about the whole panel, not a per-run decision.
   */
  changedFilesCollapsed: boolean
  changedFilesHeight: number
  /** The open panel's width, dragged wider from its left edge. */
  panelWidth: number
  toolbar: ToolbarState
  panel: PanelState
  /**
   * Which desktop editor "Open in code" deep-links to. A browser cannot detect
   * what is installed, so this remembers the reader's answer — asked once by
   * being wrong once, rather than on every task.
   */
  editor: EditorId
  pinStyle: PinStyle
  /** The demo-mode "sign up to sync" notice over the lists was closed. */
  demoSyncDismissed: boolean
  /**
   * What was typed into the chat and not sent. Collapsing the panel unmounts
   * the composer, so the text has to outlive it. One entry: the draft worth
   * keeping is the one the reader was looking at.
   */
  chatDraft: { threadId: string; text: string } | null
  /** The current task-less chat per project; absent means the original `_project` thread. */
  chatThreads: Record<string, string>
}

// The defaults are today's hardcoded startup state, so a first-time user (or one
// with blocked storage) sees no behavior change.
export const DEFAULT_UI_STATE: UiState = {
  v: 1,
  open: false,
  collapsed: false,
  tucked: false,
  tab: 'tasks',
  drawer: null,
  activeTaskId: null,
  drawing: false,
  interacting: true,
  hidden: false,
  recorder: 'idle',
  changedFilesCollapsed: false,
  changedFilesHeight: 160,
  panelWidth: 380,
  toolbar: { x: 0, y: 0, docked: false, dockTop: 60 },
  panel: { x: 0, y: 0, collapsed: false },
  editor: DEFAULT_EDITOR,
  pinStyle: 'marker',
  demoSyncDismissed: false,
  chatDraft: null,
  chatThreads: {},
}

const TABS: ReadonlyArray<UiState['tab']> = ['tasks', 'comments', 'notes']
const PHASES: ReadonlyArray<RecorderPhase> = ['idle', 'recording', 'paused']
const EDITOR_IDS: ReadonlyArray<EditorId> = EDITORS.map((e) => e.id)

/** Roughly two rows — below this the list shows nothing worth scrolling. */
export const MIN_CHANGED_FILES_HEIGHT = 72
/** Only a ceiling; the drag also leaves room for the thread above it. */
export const MAX_CHANGED_FILES_HEIGHT = 520

export const clampChangedFilesHeight = (h: number): number =>
  Math.min(Math.max(Math.round(h), MIN_CHANGED_FILES_HEIGHT), MAX_CHANGED_FILES_HEIGHT)

/** The layout everything inside the panel was built for; it only grows from here. */
export const MIN_PANEL_WIDTH = 380
export const MAX_PANEL_WIDTH = 960
/** Page left visible beside the widest panel, so the thing under test stays in reach. */
export const PAGE_ROOM = 160

/** `viewportW` adds the room-for-the-page ceiling; without it, only the fixed bounds. */
export const clampPanelWidth = (w: number, viewportW?: number): number => {
  const ceiling = viewportW ? Math.min(MAX_PANEL_WIDTH, viewportW - PAGE_ROOM) : MAX_PANEL_WIDTH
  return Math.max(MIN_PANEL_WIDTH, Math.min(Math.round(w), ceiling))
}

const stringMap = (v: unknown): Record<string, string> => {
  if (!v || typeof v !== 'object') return {}
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'))
}

const draft = (v: unknown, fallback: UiState['chatDraft']): UiState['chatDraft'] => {
  const o = v as { threadId?: unknown; text?: unknown } | null
  if (!o || typeof o !== 'object') return fallback
  return typeof o.threadId === 'string' && typeof o.text === 'string'
    ? { threadId: o.threadId, text: o.text }
    : fallback
}

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback

// Per-field coercion doubles as the version migration: a blob written by an older
// (or newer) build contributes whatever fields still typecheck, and the rest fall
// back to defaults.
function coerce(raw: unknown): UiState {
  const o = (raw ?? {}) as Record<string, unknown>
  const t = (o.toolbar ?? {}) as Record<string, unknown>
  const p = (o.panel ?? {}) as Record<string, unknown>
  const d = DEFAULT_UI_STATE
  return {
    v: 1,
    open: bool(o.open, d.open),
    collapsed: bool(o.collapsed, d.collapsed),
    tucked: bool(o.tucked, d.tucked),
    tab: TABS.includes(o.tab as UiState['tab']) ? (o.tab as UiState['tab']) : d.tab,
    drawer: typeof o.drawer === 'boolean' ? o.drawer : null,
    activeTaskId: typeof o.activeTaskId === 'string' ? o.activeTaskId : null,
    drawing: bool(o.drawing, d.drawing),
    interacting: bool(o.interacting, d.interacting),
    hidden: bool(o.hidden, d.hidden),
    recorder: PHASES.includes(o.recorder as RecorderPhase)
      ? (o.recorder as RecorderPhase)
      : d.recorder,
    changedFilesCollapsed: bool(o.changedFilesCollapsed, d.changedFilesCollapsed),
    // Clamped on read: a height stored by a build with different bounds (or a
    // hand-edited blob) must not leave the list unusably small or panel-sized.
    changedFilesHeight: clampChangedFilesHeight(
      num(o.changedFilesHeight, d.changedFilesHeight),
    ),
    panelWidth: clampPanelWidth(num(o.panelWidth, d.panelWidth)),
    toolbar: {
      x: num(t.x, d.toolbar.x),
      y: num(t.y, d.toolbar.y),
      docked: bool(t.docked, d.toolbar.docked),
      dockTop: num(t.dockTop, d.toolbar.dockTop),
    },
    panel: {
      x: num(p.x, d.panel.x),
      y: num(p.y, d.panel.y),
      collapsed: bool(p.collapsed, d.panel.collapsed),
    },
    editor: EDITOR_IDS.includes(o.editor as EditorId) ? (o.editor as EditorId) : d.editor,
    pinStyle: o.pinStyle === 'select' || o.pinStyle === 'marker' ? o.pinStyle : d.pinStyle,
    demoSyncDismissed: bool(o.demoSyncDismissed, d.demoSyncDismissed),
    chatDraft: draft(o.chatDraft, d.chatDraft),
    chatThreads: stringMap(o.chatThreads),
  }
}

export function readUiState(): UiState {
  return readSlice('ui', coerce)
}

// Read-merge-write so each consumer persists only the fields it owns.
export function writeUiState(patch: Partial<UiState>): void {
  writeSlice('ui', { ...readUiState(), ...patch })
}

import { useEffect, useRef, useState, useCallback } from 'react'
import { Button, Dropdown, Modal, Input, Alert, Popconfirm, Typography, type MenuProps } from 'antd'
import { FolderGit2, Pencil, Plus, Trash2 } from 'lucide-react'
import styles from './ProjectPicker.module.css'
import {
  createProject,
  updateProject,
  deleteProject,
  type ProjectSummary,
} from '@/utils/api'

export interface ProjectPickerProps {
  apiBase?: string
  zidlKey?: string
  /** The active team. Projects are listed and created under it. */
  teamId?: string | null
  /** A capture is waiting on this choice: ring it, focus it, and say so. */
  asking?: boolean
  /** The panel owns the list; the picker renders and mutates it. */
  projects: ProjectSummary[]
  /** A create, rename or delete landed — re-list from the owner. */
  onProjectsChanged: () => void
  active: ProjectSummary | null
  onActiveChange: (p: ProjectSummary) => void
  /** Called when the active project does not belong to the active team. */
  onActiveCleared?: () => void
  /** A project was deleted on the server; the panel decides what that means for the active one. */
  onDeleted?: (p: ProjectSummary) => void | Promise<void>
  /** A project was renamed. Which project is active did not change, only its name. */
  onRenamed?: (p: ProjectSummary) => void
  // Controlled create-modal state so the Share flow can force it open.
  createOpen: boolean
  onCreateOpenChange: (open: boolean) => void
}

export function ProjectPicker({
  apiBase,
  zidlKey,
  teamId,
  projects,
  onProjectsChanged,
  asking,
  active,
  onActiveChange,
  onActiveCleared,
  createOpen,
  onCreateOpenChange,
  onDeleted,
  onRenamed,
}: ProjectPickerProps) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  // Which row is asking "are you sure?" — also what keeps the menu from closing.
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameError, setRenameError] = useState<string | null>(null)

  // Switching team must not leave the panel publishing to a project the new
  // team cannot see. A project with no team predates scoping and is left alone.
  //
  // Guarded like `refresh`: `teamId` is restored from localStorage even with no
  // way to reach the API, so without this an offline panel would clear a stored
  // project against a team list it never fetched.
  useEffect(() => {
    if (!apiBase || !zidlKey) return
    if (!teamId || !active?.teamId) return
    if (active.teamId !== teamId) onActiveCleared?.()
  }, [apiBase, zidlKey, teamId, active, onActiveCleared])

  // Taking focus is the whole affordance: the reader is sent here mid-capture,
  // so the control they need has to be the one under the cursor.
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (asking) triggerRef.current?.focus()
  }, [asking])

  // Only announces the choice; the owner persists it once queued drawings have
  // flushed to the board being left.
  const select = (p: ProjectSummary) => {
    onActiveChange(p)
  }

  /**
   * Deleting is server-first: the row only leaves the list once the API has
   * agreed, so a failed call cannot make a project look gone while it still
   * exists. The cascade (board, sessions, share links) happens server-side —
   * see DELETE /api/projects/:id.
   */
  const remove = async (p: ProjectSummary) => {
    if (!apiBase || !zidlKey) return
    setDeleteError(null)
    setDeletingId(p.id)
    try {
      await deleteProject(apiBase, zidlKey, p.id)
      onProjectsChanged()
      setConfirmId(null)
      // The menu deliberately stays open: the row vanishing from the list under
      // the cursor IS the confirmation that it worked, and deleting two stale
      // projects in a row is the common case.
      await onDeleted?.(p)
    } catch {
      setDeleteError(`Could not delete ${p.name}. Check your connection and try again.`)
      setConfirmId(null)
    } finally {
      setDeletingId(null)
    }
  }

  const beginRename = (p: ProjectSummary) => {
    setRenameError(null)
    setDraftName(p.name)
    setEditingId(p.id)
  }

  const cancelRename = () => {
    setEditingId(null)
    setDraftName('')
  }

  /**
   * Save the edited name. A blank one is not an error to report, it is a
   * non-edit — the server would reject it anyway (PATCH ignores an empty
   * name), so asking is pointless.
   */
  const commitRename = async (p: ProjectSummary) => {
    const next = draftName.trim()
    if (!apiBase || !zidlKey || !next) return
    if (next === p.name) {
      cancelRename()
      return
    }
    setRenameError(null)
    setRenamingId(p.id)
    try {
      const updated = await updateProject(apiBase, zidlKey, p.id, { name: next })
      onProjectsChanged()
      cancelRename()
      onRenamed?.(updated)
    } catch {
      setRenameError(`Could not rename ${p.name}. Check your connection and try again.`)
    } finally {
      setRenamingId(null)
    }
  }

  const projectRow = (p: ProjectSummary) => (
    // Capped rather than content-sized: an antd menu is as wide as its widest
    // item, so one long project name would drag the whole dropdown past the
    // 380px panel it hangs off.
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        justifyContent: 'space-between',
        width: '100%',
        maxWidth: 260,
      }}
    >
      {editingId === p.id ? (
        // Every key is swallowed: antd's Menu binds Enter to "activate this
        // item" and the arrows to roving focus, so without this, typing in the
        // box would drive the menu instead of the field.
        <span
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          style={{ flex: 1, minWidth: 0 }}
        >
          <Input
            size="small"
            autoFocus
            value={draftName}
            disabled={renamingId === p.id}
            aria-label={`New name for ${p.name}`}
            onChange={(e) => setDraftName(e.target.value)}
            onPressEnter={() => void commitRename(p)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancelRename()
            }}
          />
        </span>
      ) : (
        // flex:1 alone is not enough — a flex item's default min-width:auto
        // refuses to shrink below its content, so the ellipsis would never
        // engage. minWidth:0 is what actually lets the name give way.
        <Typography.Text
          ellipsis={{ tooltip: p.name }}
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: 'inherit',
          }}
        >
          {p.name}
        </Typography.Text>
      )}
      {/*
        The trash lives inside the row that selects the project, so its click
        must not reach the menu — stopPropagation here rather than in the
        Popconfirm, whose own buttons render in a portal and never bubble here.
      */}
      <span onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 2 }}>
        {editingId !== p.id && (
          <Button
            type="text"
            size="small"
            aria-label={`Rename ${p.name}`}
            icon={<Pencil size={13} />}
            onClick={() => beginRename(p)}
          />
        )}
        <Popconfirm
          title="Delete this project?"
          description={
            <span style={{ display: 'inline-block', maxWidth: 240 }}>
              Its board and every shared session go with it, and any share links
              already handed out will stop working.
              {active?.id === p.id && ' Unpublished work on this project is discarded.'}
            </span>
          }
          open={confirmId === p.id}
          onOpenChange={(o) => setConfirmId(o ? p.id : null)}
          okText="Delete"
          cancelText="Cancel"
          okButtonProps={{ danger: true, loading: deletingId === p.id }}
          onConfirm={() => remove(p)}
          onCancel={() => setConfirmId(null)}
        >
          <Button
            type="text"
            size="small"
            danger
            aria-label={`Delete ${p.name}`}
            icon={<Trash2 size={13} />}
          />
        </Popconfirm>
      </span>
    </span>
  )

  const items: MenuProps['items'] = [
    ...(renameError
      ? [
          {
            key: '__rename_error__',
            disabled: true,
            label: <Alert type="error" showIcon message={renameError} />,
          },
        ]
      : []),
    ...(deleteError
      ? [
          {
            key: '__delete_error__',
            disabled: true,
            label: <Alert type="error" showIcon message={deleteError} />,
          },
        ]
      : []),
    ...projects.map((p) => ({ key: p.id, label: projectRow(p) })),
    { type: 'divider' as const },
    { key: '__new__', label: 'New project', icon: <Plus size={13} /> },
  ]

  const onMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === '__delete_error__' || key === '__rename_error__') return
    if (key === '__new__') {
      onCreateOpenChange(true)
      return
    }
    const p = projects.find((x) => x.id === key)
    if (p) select(p)
  }

  const submit = async () => {
    if (!apiBase || !zidlKey || !name.trim()) return
    setCreateError(null)
    setBusy(true)
    try {
      const p = await createProject(apiBase, zidlKey, name.trim(), teamId)
      onProjectsChanged()
      select(p)
      setName('')
      onCreateOpenChange(false)
    } catch {
      setCreateError('Could not create the project. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dropdown
        trigger={['click']}
        menu={{ items, onClick: onMenuClick }}
        open={open}
        onOpenChange={(o) => {
          // A Popconfirm renders in its own portal, so clicking it reads as a
          // click outside the menu and would close it out from under the
          // question being asked. Hold the menu open until the row is answered.
          if (!o && confirmId) return
          setOpen(o)
          if (o) {
            setDeleteError(null)
            setRenameError(null)
            onProjectsChanged()
          } else {
            cancelRename()
          }
        }}
      >
        <Button
          size="small"
          icon={<FolderGit2 size={14} />}
          ref={triggerRef}
          data-asking={asking ? 'true' : undefined}
          className={asking ? styles.asking : undefined}
        >
          {active ? (
            // The 380px header shares its right half with the board controls,
            // so a long project name has to ellipsise rather than push them off
            // the panel. display/verticalAlign are set here rather than left to
            // antd because max-width and overflow do nothing on an inline box.
            <Typography.Text
              ellipsis={{ tooltip: active.name }}
              style={{
                maxWidth: 120,
                display: 'inline-block',
                verticalAlign: 'bottom',
                color: 'inherit',
              }}
            >
              {active.name}
            </Typography.Text>
          ) : (
            'Select project'
          )}
        </Button>
      </Dropdown>
      <Modal
        title="New project"
        open={createOpen}
        onCancel={() => {
          setCreateError(null)
          onCreateOpenChange(false)
        }}
        okText="Create"
        okButtonProps={{ loading: busy, disabled: !name.trim() }}
        onOk={submit}
        getContainer={false}
      >
        {createError && (
          <Alert type="error" showIcon message={createError} style={{ marginBottom: 8 }} />
        )}
        <Input
          placeholder="Project name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onPressEnter={submit}
        />
      </Modal>
    </>
  )
}

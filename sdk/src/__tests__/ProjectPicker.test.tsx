import { useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '../utils/api'
import { ProjectPicker, type ProjectPickerProps } from '../components/DevScribePanel/modules/Projects/ProjectPicker'

// createOpen is a controlled prop in the real app (the overlay owns the
// state, so Share can force the modal open). Tests that drive the
// "New project" menu entry rather than starting with createOpen already true
// need that same wiring, or the click never actually opens the modal.
function ControlledProjectPicker(props: Omit<ProjectPickerProps, 'createOpen' | 'onCreateOpenChange'>) {
  const [createOpen, setCreateOpen] = useState(false)
  return <ProjectPicker {...props} createOpen={createOpen} onCreateOpenChange={setCreateOpen} />
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('ProjectPicker', () => {
  it('lists projects and selects one', async () => {
    const projects = [
      { id: 'p1', name: 'Acme', writeKey: 'pk_1' },
      { id: 'p2', name: 'Beta', writeKey: 'pk_2' },
    ]
    const onActiveChange = vi.fn()
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={projects}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={onActiveChange}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /select project/i }))
    await userEvent.click(await screen.findByText('Beta'))
    expect(onActiveChange).toHaveBeenCalledWith({ id: 'p2', name: 'Beta', writeKey: 'pk_2' })
  })

  it('creates a project from the modal', async () => {
    const projects: api.ProjectSummary[] = []
    vi.spyOn(api, 'createProject').mockResolvedValue({ id: 'p9', name: 'New', writeKey: 'pk_9' })
    const onActiveChange = vi.fn()
    const onCreateOpenChange = vi.fn()
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={projects}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={onActiveChange}
        createOpen={true}
        onCreateOpenChange={onCreateOpenChange}
      />,
    )
    await userEvent.type(await screen.findByPlaceholderText(/project name/i), 'New')
    await userEvent.click(screen.getByRole('button', { name: /create/i }))
    expect(api.createProject).toHaveBeenCalledWith('http://api.test', 'zk_1', 'New', undefined)
    await vi.waitFor(() => expect(onActiveChange).toHaveBeenCalledWith({ id: 'p9', name: 'New', writeKey: 'pk_9' }))
  })

  it('shows an error and keeps the modal open when createProject fails', async () => {
    const projects: api.ProjectSummary[] = []
    vi.spyOn(api, 'createProject').mockRejectedValue(new Error('boom'))
    const onActiveChange = vi.fn()
    const onCreateOpenChange = vi.fn()
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={projects}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={onActiveChange}
        createOpen={true}
        onCreateOpenChange={onCreateOpenChange}
      />,
    )
    await userEvent.type(await screen.findByPlaceholderText(/project name/i), 'New')
    await userEvent.click(screen.getByRole('button', { name: /create/i }))
    await screen.findByText(/could not create/i)
    expect(onActiveChange).not.toHaveBeenCalled()
    expect(onCreateOpenChange).not.toHaveBeenCalledWith(false)
  })

  // Listing moved to useProjects, which has its own test for the team scoping.
  it('files a new project under the active team', async () => {
    const createSpy = vi
      .spyOn(api, 'createProject')
      .mockResolvedValue({ id: 'p9', name: 'Fresh', writeKey: 'wk', teamId: 'tm_web' })
    render(
      <ControlledProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_a"
        teamId="tm_web"
        projects={[]}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={() => {}}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /select project/i }))
    await userEvent.click(await screen.findByText('New project'))
    await userEvent.type(screen.getByPlaceholderText('Project name'), 'Fresh')
    await userEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith('http://api.test', 'zk_a', 'Fresh', 'tm_web'),
    )
  })

  // Otherwise the panel keeps publishing to a project the new team cannot see.
  it('clears the active project when it does not belong to the new team', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue([])
    const onActiveCleared = vi.fn()
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_a"
        teamId="tm_api"
        projects={[]}
        onProjectsChanged={vi.fn()}
        active={{ id: 'p1', name: 'Shop', writeKey: 'wk', teamId: 'tm_web' }}
        onActiveChange={() => {}}
        onActiveCleared={onActiveCleared}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    await waitFor(() => expect(onActiveCleared).toHaveBeenCalled())
  })

  // Offline, `teamId` still comes back from localStorage while the team list
  // never arrives — so a mismatch here proves nothing, and clearing on it would
  // lose the project selection of a panel that is working perfectly well.
  it('keeps the active project when there is no way to reach the API', async () => {
    const onActiveCleared = vi.fn()
    render(
      <ProjectPicker
        teamId="tm_api"
        projects={[]}
        onProjectsChanged={vi.fn()}
        active={{ id: 'p1', name: 'Shop', writeKey: 'wk', teamId: 'tm_web' }}
        onActiveChange={() => {}}
        onActiveCleared={onActiveCleared}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    await screen.findByRole('button', { name: 'Shop' })
    expect(onActiveCleared).not.toHaveBeenCalled()
  })

  it('keeps the active project when it does belong to the team', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue([])
    const onActiveCleared = vi.fn()
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_a"
        teamId="tm_web"
        projects={[]}
        onProjectsChanged={vi.fn()}
        active={{ id: 'p1', name: 'Shop', writeKey: 'wk', teamId: 'tm_web' }}
        onActiveChange={() => {}}
        onActiveCleared={onActiveCleared}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    await screen.findByRole('button', { name: 'Shop' })
    expect(onActiveCleared).not.toHaveBeenCalled()
  })

  // Truncation is visual only: the whole name stays in the DOM so it can be
  // read out, selected and copied, and the trigger keeps its accessible name.
  it('ellipsises a long project name without dropping it', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue([])
    const name = 'Checkout redesign — payments and refunds workstream'
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_a"
        projects={[]}
        onProjectsChanged={vi.fn()}
        active={{ id: 'p1', name, writeKey: 'wk' }}
        onActiveChange={() => {}}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    const label = screen.getByText(name)
    expect(label).toHaveStyle({ maxWidth: '120px' })
    expect(screen.getByRole('button', { name: new RegExp(name.slice(0, 20), 'i') })).toBeInTheDocument()
  })
})

describe('ProjectPicker deletion', () => {
  const two = () => [
    { id: 'p1', name: 'Acme', writeKey: 'pk_1' },
    { id: 'p2', name: 'Beta', writeKey: 'pk_2' },
  ]

  function renderPicker(over: Partial<ProjectPickerProps> = {}) {
    return render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={two()}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={() => {}}
        createOpen={false}
        onCreateOpenChange={() => {}}
        {...over}
      />,
    )
  }

  /** Open the menu and press the trash on one row, leaving the confirm showing. */
  async function askToDelete(name: string) {
    await userEvent.click(screen.getByRole('button', { name: /select project|acme|beta/i }))
    await userEvent.click(await screen.findByRole('button', { name: `Delete ${name}` }))
  }

  it('deletes a project once the confirmation is accepted', async () => {
    const del = vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined)
    const onProjectsChanged = vi.fn()
    renderPicker({ onProjectsChanged })

    await askToDelete('Beta')
    await userEvent.click(await screen.findByRole('button', { name: /^delete$/i }))

    await waitFor(() => expect(del).toHaveBeenCalledWith('http://api.test', 'zk_1', 'p2'))
    // The row leaves when the owner re-lists. The picker's job is to say so.
    await waitFor(() => expect(onProjectsChanged).toHaveBeenCalled())
  })

  // The whole point of the Popconfirm: the destructive call must not have run.
  it('deletes nothing when the confirmation is dismissed', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    const del = vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined)
    renderPicker()

    await askToDelete('Beta')
    await userEvent.click(await screen.findByRole('button', { name: /cancel/i }))

    expect(del).not.toHaveBeenCalled()
    expect(screen.getByText('Beta')).toBeInTheDocument()
  })

  // The trash sits inside the row that selects the project, so its click must
  // not also switch the panel to the project being deleted.
  it('does not select the project whose trash was pressed', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined)
    const onActiveChange = vi.fn()
    renderPicker({ onActiveChange })

    await askToDelete('Beta')

    expect(onActiveChange).not.toHaveBeenCalled()
  })

  it('announces the deleted project so the panel can clear its local work', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined)
    const onDeleted = vi.fn()
    renderPicker({ active: two()[1], onDeleted })

    await askToDelete('Beta')
    await userEvent.click(await screen.findByRole('button', { name: /^delete$/i }))

    await waitFor(() =>
      expect(onDeleted).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2' })),
    )
  })

  it('keeps the project and explains itself when the delete fails', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    vi.spyOn(api, 'deleteProject').mockRejectedValue(new api.SyncError(500, 'nope'))
    const onDeleted = vi.fn()
    renderPicker({ onDeleted })

    await askToDelete('Beta')
    await userEvent.click(await screen.findByRole('button', { name: /^delete$/i }))

    expect(await screen.findByText(/could not delete/i)).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
  })
})

describe('ProjectPicker rename', () => {
  const two = () => [
    { id: 'p1', name: 'Acme', writeKey: 'pk_1' },
    { id: 'p2', name: 'Beta', writeKey: 'pk_2' },
  ]

  function renderPicker(over: Partial<ProjectPickerProps> = {}) {
    return render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={two()}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={() => {}}
        createOpen={false}
        onCreateOpenChange={() => {}}
        {...over}
      />,
    )
  }

  /** Open the menu and put one row into edit mode. */
  async function startRename(name: string) {
    await userEvent.click(screen.getByRole('button', { name: /select project|acme|beta/i }))
    await userEvent.click(await screen.findByRole('button', { name: `Rename ${name}` }))
    return screen.getByDisplayValue(name)
  }

  it('renames a project from the row and leaves the menu open', async () => {
    const update = vi
      .spyOn(api, 'updateProject')
      .mockResolvedValue({ id: 'p2', name: 'Beta web', writeKey: 'pk_2', teamId: null })
    const onProjectsChanged = vi.fn()

    renderPicker({ onProjectsChanged })
    const input = await startRename('Beta')
    await userEvent.clear(input)
    await userEvent.type(input, 'Beta web{Enter}')

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('http://api.test', 'zk_1', 'p2', { name: 'Beta web' }),
    )
    // The new name arrives with the owner's next listing; onRenamed and this
    // are what the picker itself promises.
    await waitFor(() => expect(onProjectsChanged).toHaveBeenCalled())
    // Still open: the row is right there to keep working with.
    expect(screen.getByText('Acme')).toBeInTheDocument()
  })

  it('abandons the edit on Escape without calling the api', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    const update = vi.spyOn(api, 'updateProject')

    renderPicker()
    const input = await startRename('Beta')
    await userEvent.clear(input)
    await userEvent.type(input, 'Nope{Escape}')

    expect(update).not.toHaveBeenCalled()
    expect(await screen.findByText('Beta')).toBeInTheDocument()
  })

  // Same hazard as the trash: the pencil sits in the row that selects.
  it('does not select the project whose pencil was pressed', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    const onActiveChange = vi.fn()
    renderPicker({ onActiveChange })

    await startRename('Beta')

    expect(onActiveChange).not.toHaveBeenCalled()
  })

  it('announces the rename so the panel can update the active project', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    vi.spyOn(api, 'updateProject').mockResolvedValue({
      id: 'p2',
      name: 'Beta web',
      writeKey: 'pk_2',
      teamId: null,
    })
    const onRenamed = vi.fn()
    renderPicker({ active: two()[1], onRenamed })

    const input = await startRename('Beta')
    await userEvent.clear(input)
    await userEvent.type(input, 'Beta web{Enter}')

    await waitFor(() =>
      expect(onRenamed).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2', name: 'Beta web' })),
    )
  })

  it('keeps the old name and explains itself when the rename fails', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    vi.spyOn(api, 'updateProject').mockRejectedValue(new api.SyncError(500, 'nope'))

    renderPicker()
    const input = await startRename('Beta')
    await userEvent.clear(input)
    await userEvent.type(input, 'Beta web{Enter}')

    expect(await screen.findByText(/could not rename/i)).toBeInTheDocument()
    // The edit stays open holding what was typed, so the save can be retried
    // without retyping it. The stored name is untouched until one succeeds.
    expect(screen.getByDisplayValue('Beta web')).toBeInTheDocument()
    await userEvent.type(screen.getByDisplayValue('Beta web'), '{Escape}')
    expect(await screen.findByText('Beta')).toBeInTheDocument()
  })

  it('refuses to save an empty name', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(two())
    const update = vi.spyOn(api, 'updateProject')

    renderPicker()
    const input = await startRename('Beta')
    await userEvent.clear(input)
    await userEvent.type(input, '   {Enter}')

    expect(update).not.toHaveBeenCalled()
  })
})

describe('ProjectPicker row width', () => {
  const long = 'Checkout redesign — payments, refunds and dispute handling workstream'

  it('caps the row and lets the name shrink instead of widening the menu', async () => {
    render(
      <ProjectPicker
        apiBase="http://api.test"
        zidlKey="zk_1"
        projects={[{ id: 'p1', name: long, writeKey: 'pk_1' }]}
        onProjectsChanged={vi.fn()}
        active={null}
        onActiveChange={() => {}}
        createOpen={false}
        onCreateOpenChange={() => {}}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /select project/i }))

    // The name is the flex item that gives: without min-width:0 a flex child
    // refuses to shrink below its content, so the ellipsis never engages and
    // the dropdown grows to fit the longest project instead.
    const label = await screen.findByText(long)
    // Read off the inline style rather than toHaveStyle: it normalises a
    // unitless 0 inconsistently and would pass on an unconstrained element.
    const style = label.getAttribute('style') ?? ''
    expect(style).toContain('min-width: 0')
    expect(style).toContain('text-overflow: ellipsis')
    expect(label).toHaveStyle({ flex: '1' })
    expect(label.parentElement).toHaveStyle({ maxWidth: '260px' })

    // Truncation is visual only — the whole name stays readable and copyable.
    expect(label).toHaveTextContent(long)
  })
})

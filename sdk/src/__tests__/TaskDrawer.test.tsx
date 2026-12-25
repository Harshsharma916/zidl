import { describe, it, expect, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ScreenMark } from '@/utils/mark'
import { createTask } from '@common/session'
import type { Label } from '@common/labels'
import type { TeamMember } from '@/utils/api'
import TaskDrawer from '../components/DevScribePanel/modules/Tasks/TaskDrawer'
import {
  MAX_IMAGE_BYTES,
  imageTooLargeMessage,
} from '../components/DevScribePanel/modules/Tasks/utils/taskForm'

function setup() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const onSave = vi.fn()
  render(<TaskDrawer route="/checkout" right={380} onSave={onSave} onCancel={() => {}} />)
  return { onSave }
}

describe('TaskDrawer', () => {
  it('saves a new task with the attached image stored as a data URL', async () => {
    const { onSave } = setup()

    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'broken cart')

    const file = new File([new Uint8Array([1, 2, 3, 4])], 'shot.png', { type: 'image/png' })
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(input, file)

    // preview + Remove appears once the FileReader resolves the data URL
    await screen.findByRole('button', { name: /remove/i })

    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const task = onSave.mock.calls[0][0]
    expect(task.title).toBe('broken cart')
    expect(task.route).toBe('/checkout')
    expect(task.image).toMatch(/^data:image\/png/)
  })

  // The pin the marker anchors to is built here from the captured mark, so an
  // anchoring field that captureMark records but this drops never reaches the
  // renderer.
  it('carries the anchoring fields from the mark onto the saved pin', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const onSave = vi.fn()
    const screenMark: ScreenMark = {
      x: 50,
      y: 25,
      scrollX: 0,
      scrollY: 240,
      offsetXNorm: 0.5,
      offsetYNorm: 0.25,
      locator: "getByRole('button', { name: \"Save\" })",
      locatorMethod: 'role',
      cssPath: 'form.profile > button',
      viewContext: 'label:Edit profile',
      appUrl: 'http://localhost:3000',
      route: '/checkout',
    }
    render(
      <TaskDrawer
        screenMark={screenMark}
        route="/checkout"
        right={380}
        onSave={onSave}
        onCancel={() => {}}
      />,
    )

    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'misaligned')
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    const { pin } = onSave.mock.calls[0][0]
    expect(pin.cssPath).toBe('form.profile > button')
    expect(pin.locator).toBe("getByRole('button', { name: \"Save\" })")
    expect(pin.offsetYNorm).toBe(0.25)
    expect(pin.viewContext).toBe('label:Edit profile')
  })

  it('rejects an oversized image, naming both sizes', async () => {
    setup()
    const size = MAX_IMAGE_BYTES + 1
    const big = new File([new Uint8Array(size)], 'big.png', { type: 'image/png' })
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(input, big)

    // Asserted against the derived message, not a literal: the old test
    // hardcoded "2 MB" and outlived the constant it was describing.
    expect(await screen.findByText(imageTooLargeMessage(size))).toBeInTheDocument()
    // no preview was created
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull()
  })

  it('accepts an image just under the cap', async () => {
    setup()
    const ok = new File([new Uint8Array(MAX_IMAGE_BYTES - 1)], 'ok.png', { type: 'image/png' })
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await userEvent.upload(input, ok)

    expect(await screen.findByRole('button', { name: /remove/i })).toBeInTheDocument()
  })
})

describe('TaskDrawer source location', () => {
  const mark: ScreenMark = {
    x: 10,
    y: 10,
    locator: '',
    locatorMethod: '',
    appUrl: 'http://localhost:3000',
    route: '/checkout',
    detectedFile: '/Users/you/code/shop/src/pages/Cart.tsx',
    detectedLine: 42,
  }

  it('shows the path from the repo folder, not from the build machine', () => {
    render(
      <TaskDrawer
        screenMark={mark}
        route="/checkout"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const meta = screen.getByTestId('zidl-source-meta')
    expect(meta).toHaveTextContent('shop/src/pages/Cart.tsx:42')
    expect(meta.textContent).not.toContain('/Users/you')
  })

  // The edit path carries no mark, so before the stored pin was consulted this
  // block rendered empty for every task opened from the Edit button.
  it('reads the stored pin when a task is opened for editing', () => {
    const task = createTask({ route: '/checkout', title: 'Cart total wrong', severity: 'med' })
    task.pin = {
      locator: '',
      locatorMethod: '',
      xNorm: 0.1,
      yNorm: 0.1,
      captureW: 1200,
      captureH: 800,
      detectedFile: '/Users/you/code/shop/src/pages/Cart.tsx',
      detectedLine: 42,
    }
    render(
      <TaskDrawer
        initialTask={task}
        route="/checkout"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByTestId('zidl-source-meta')).toHaveTextContent(
      'shop/src/pages/Cart.tsx:42',
    )
  })

  // Pins captured against a production bundle carry whatever the minifier
  // called the component — `0`, `Dd`. Those were stored before the capture path
  // stopped recording them, and rendering one where a file path belongs reads
  // as a broken path rather than as "no source".
  it('hides a minified component name stored on an older pin', () => {
    const task = createTask({ route: '/tests', title: 'Change text editor', severity: 'med' })
    task.pin = {
      locator: '',
      locatorMethod: '',
      xNorm: 0.1,
      yNorm: 0.1,
      captureW: 1200,
      captureH: 800,
      componentName: '0',
    }
    render(
      <TaskDrawer
        initialTask={task}
        route="/tests"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const meta = screen.getByTestId('zidl-source-meta')
    expect(meta).toHaveTextContent('/tests')
    expect(meta.textContent).not.toContain('0')
  })

  it('copies the full path, which is what an editor needs', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    render(
      <TaskDrawer
        screenMark={mark}
        route="/checkout"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /copy full path/i }))
    expect(writeText).toHaveBeenCalledWith('/Users/you/code/shop/src/pages/Cart.tsx:42')
  })
})

const labels: Label[] = [{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }]
const members: TeamMember[] = [
  { id: 'usr_ann', name: 'Ann', role: 'owner' },
  { id: 'usr_bo', name: 'Bo', role: 'member' },
]

describe('TaskDrawer label and assignee', () => {
  it('defaults a new task to the bug label and the default assignee', async () => {
    const onSave = vi.fn()
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId="usr_ann"
        meId="usr_ann"
      />,
    )
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'A thing')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    const saved = onSave.mock.calls[0][0]
    expect(saved.label).toBe('bug')
    expect(saved.assigneeId).toBe('usr_ann')
    expect(saved.assigneeName).toBe('Ann')
    expect(saved.reporterId).toBe('usr_ann')
  })

  it('offers built-ins and team customs, and saves the chosen one', async () => {
    const onSave = vi.fn()
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId={null}
        meId={null}
      />,
    )
    await userEvent.click(screen.getByLabelText('Label'))
    expect(await screen.findByTitle('Feature')).toBeInTheDocument()
    await userEvent.click(await screen.findByTitle('Perf'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0].label).toBe('lbl_perf')
  })

  it('records the assignee name so a reader with no team access can render it', async () => {
    const onSave = vi.fn()
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId="usr_ann"
        meId={null}
      />,
    )
    await userEvent.click(screen.getByLabelText('Assign to'))
    await userEvent.click(await screen.findByTitle('Bo'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0]).toMatchObject({ assigneeId: 'usr_bo', assigneeName: 'Bo' })
  })

  // No team reachable must not read as "nobody to assign to".
  it('hides the assignee select entirely when there are no members', () => {
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        labels={[]}
        members={[]}
        defaultAssigneeId={null}
        meId={null}
      />,
    )
    expect(screen.queryByLabelText('Assign to')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Label')).toBeInTheDocument()
  })

  it('keeps an existing task\'s label and assignee when editing', async () => {
    const onSave = vi.fn()
    const existing = {
      ...createTask({ route: '/' }),
      title: 'Old',
      label: 'lbl_perf',
      assigneeId: 'usr_bo',
      assigneeName: 'Bo',
      reporterId: 'usr_ann',
    }
    render(
      <TaskDrawer
        route="/"
        right={380}
        initialTask={existing}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId="usr_ann"
        meId="usr_ann"
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0]).toMatchObject({
      label: 'lbl_perf',
      assigneeId: 'usr_bo',
      // Editing must not re-stamp the original reporter.
      reporterId: 'usr_ann',
    })
  })

  // An assignee the member list cannot explain is KEPT INTACT. The
  // list is empty whenever /api/sdk/teams is unreachable, so recomputing the
  // name from it would blank a teammate's assignment on an unrelated edit.
  it('preserves the assignee name when the member list is unavailable', async () => {
    const onSave = vi.fn()
    const existing = {
      ...createTask({ route: '/' }),
      title: 'Old',
      assigneeId: 'usr_bo',
      assigneeName: 'Bo',
    }
    render(
      <TaskDrawer
        route="/"
        right={380}
        initialTask={existing}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={[]}
        members={[]}
        defaultAssigneeId={null}
        meId={null}
      />,
    )
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0]).toMatchObject({
      assigneeId: 'usr_bo',
      assigneeName: 'Bo',
    })
  })

  // The other half of the rule above: "no member explains this id" preserves,
  // but "there is no id" clears. Keeping the name here would leave the card —
  // and the published snapshot — reading Bo on a task nobody is assigned to.
  it('clears the stored name when the assignee is cleared', async () => {
    const onSave = vi.fn()
    const existing = {
      ...createTask({ route: '/' }),
      title: 'Old',
      assigneeId: 'usr_bo',
      assigneeName: 'Bo',
    }
    render(
      <TaskDrawer
        route="/"
        right={380}
        initialTask={existing}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId="usr_ann"
        meId="usr_ann"
      />,
    )
    await userEvent.click(document.querySelector('.ant-select-clear')!)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    const saved = onSave.mock.calls[0][0]
    expect(saved.assigneeId).toBeUndefined()
    expect(saved.assigneeName).toBeUndefined()
  })
})

describe('TaskDrawer inline label creation', () => {
  const renderWith = (onCreateLabel: (n: string, c: string) => Promise<Label>) => {
    const onSave = vi.fn()
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={onSave}
        onCancel={vi.fn()}
        labels={labels}
        members={members}
        defaultAssigneeId={null}
        meId={null}
        onCreateLabel={onCreateLabel}
      />,
    )
    return onSave
  }

  it('creates a label and selects it immediately', async () => {
    const created = { id: 'lbl_chore', name: 'Chore', color: '#faad14' }
    const onCreateLabel = vi.fn().mockResolvedValue(created)
    const onSave = renderWith(onCreateLabel)

    await userEvent.click(screen.getByLabelText('Label'))
    await userEvent.click(await screen.findByText('Create label…'))
    await userEvent.type(screen.getByPlaceholderText('Label name'), 'Chore')
    await userEvent.click(screen.getByRole('button', { name: 'Create label' }))

    await waitFor(() => expect(onCreateLabel).toHaveBeenCalledWith('Chore', expect.any(String)))
    await userEvent.type(screen.getByPlaceholderText('Short summary of the task'), 'T')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave.mock.calls[0][0].label).toBe('lbl_chore')
  })

  // The name is the work; losing it to a failed request would be the worst part
  // of the flow.
  it('keeps the typed name and explains when creation fails', async () => {
    const onCreateLabel = vi.fn().mockRejectedValue(new Error('409'))
    renderWith(onCreateLabel)

    await userEvent.click(screen.getByLabelText('Label'))
    await userEvent.click(await screen.findByText('Create label…'))
    await userEvent.type(screen.getByPlaceholderText('Label name'), 'Perf')
    await userEvent.click(screen.getByRole('button', { name: 'Create label' }))

    expect(await screen.findByText(/could not create that label/i)).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Label name')).toHaveValue('Perf')
  })

  it('offers no create row when there is no team to create on', async () => {
    render(
      <TaskDrawer
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        labels={[]}
        members={[]}
        defaultAssigneeId={null}
        meId={null}
      />,
    )
    await userEvent.click(screen.getByLabelText('Label'))
    expect(screen.queryByText('Create label…')).not.toBeInTheDocument()
  })
})

describe('TaskDrawer comments', () => {
  const existing = () => ({
    ...createTask({ route: '/checkout', title: 'broken cart', severity: 'med' as const }),
    id: 't1',
    comments: [
      { id: 'c1', text: 'still broken on staging', authorName: 'Ada', createdAt: 1 },
    ],
  })

  function setupThread(onAddComment = vi.fn().mockResolvedValue(undefined)) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    render(
      <TaskDrawer
        route="/checkout"
        right={380}
        initialTask={existing()}
        onSave={vi.fn()}
        onCancel={() => {}}
        onAddComment={onAddComment}
      />,
    )
    return { onAddComment }
  }

  it('shows the existing thread', () => {
    setupThread()

    expect(screen.getByText('still broken on staging')).toBeInTheDocument()
    expect(screen.getByText('Ada')).toBeInTheDocument()
  })

  it('posts a comment on Enter without touching Save', async () => {
    const { onAddComment } = setupThread()

    await userEvent.type(screen.getByLabelText('Add a comment'), 'reproduced on mobile{Enter}')

    await waitFor(() => expect(onAddComment).toHaveBeenCalledWith('reproduced on mobile'))
  })

  it('clears the box once the comment is stored', async () => {
    setupThread()
    const box = screen.getByLabelText('Add a comment')

    await userEvent.type(box, 'one more{Enter}')

    await waitFor(() => expect(box).toHaveValue(''))
  })

  it('does not post an empty comment', async () => {
    const { onAddComment } = setupThread()

    await userEvent.type(screen.getByLabelText('Add a comment'), '   {Enter}')

    expect(onAddComment).not.toHaveBeenCalled()
  })

  // scrollIntoView scrolls every scrollable ancestor, not just the thread, so
  // following the thread on mount also dragged the modal body down and opened
  // Edit with the pin button already scrolled off the top.
  it('does not scroll the modal body to reach the thread', () => {
    const spy = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = spy
    try {
      setupThread()
    } finally {
      Element.prototype.scrollIntoView = original
    }

    expect(spy).not.toHaveBeenCalled()
  })

  // A task that has not been saved has no id to hang a thread on.
  it('offers no thread on a new task', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    render(
      <TaskDrawer
        route="/checkout"
        right={380}
        onSave={vi.fn()}
        onCancel={() => {}}
        onAddComment={vi.fn()}
      />,
    )

    expect(screen.queryByLabelText('Add a comment')).not.toBeInTheDocument()
  })
})

describe('TaskDrawer screenshots', () => {
  const shot = { mediaType: 'image/png' as const, dataUrl: 'data:image/png;base64,AAAA', bytes: 3, width: 1, height: 1 }
  const drawer = (extra: Partial<ComponentProps<typeof TaskDrawer>> = {}) =>
    render(
      <TaskDrawer route="/" right={380} onSave={vi.fn()} onCancel={vi.fn()} labels={[]} members={[]}
        defaultAssigneeId={null} meId={null} {...extra} />,
    )

  it('attaches what the screenshot captured', async () => {
    const onScreenshot = vi.fn(async () => shot)
    drawer({ onScreenshot })
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot' }))
    expect(onScreenshot).toHaveBeenCalled()
    expect(await screen.findByAltText('Attached screenshot')).toHaveAttribute('src', shot.dataUrl)
  })

  it('changes nothing when the screenshot is cancelled', async () => {
    drawer({ onScreenshot: vi.fn(async () => null) })
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot' }))
    expect(screen.queryByAltText('Attached screenshot')).not.toBeInTheDocument()
  })

  it('says why a screenshot could not be attached', async () => {
    const { CaptureError } = await import('@/capture/errors')
    drawer({ onScreenshot: vi.fn(async () => Promise.reject(new CaptureError('too_large', 'x'))) })
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot' }))
    expect(await screen.findByText(/too large to attach/)).toBeInTheDocument()
  })

  it('takes a screenshot handed in from the toolbar', async () => {
    drawer({ incomingImage: { dataUrl: shot.dataUrl, id: 1 } })
    expect(await screen.findByAltText('Attached screenshot')).toHaveAttribute('src', shot.dataUrl)
  })

  it('offers no Screenshot button where capture is unavailable', () => {
    drawer()
    expect(screen.queryByRole('button', { name: 'Screenshot' })).not.toBeInTheDocument()
  })
})

describe('TaskDrawer covered pin notice', () => {
  it("says when the task's pin is behind the panel, and offers to show it", async () => {
    const onShowPin = vi.fn()
    render(<TaskDrawer route="/" right={380} onSave={vi.fn()} onCancel={() => {}} pinCovered onShowPin={onShowPin} />)
    expect(screen.getByText('Pin is behind the panel')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(onShowPin).toHaveBeenCalledTimes(1)
  })

  it('says nothing when the pin is in view', () => {
    render(<TaskDrawer route="/" right={380} onSave={vi.fn()} onCancel={() => {}} onShowPin={vi.fn()} />)
    expect(screen.queryByText('Pin is behind the panel')).not.toBeInTheDocument()
  })
})

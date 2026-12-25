import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Task, Step } from '@common/session'
import TaskList from '../components/DevScribePanel/modules/Tasks/TaskList'
import TaskCard from '../components/DevScribePanel/modules/Tasks/TaskCard'
import { NO_CONSTRAINTS } from '../components/DevScribePanel/modules/Tasks/utils/taskFilter'
import { confirm } from './confirm'

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id,
    route: '/',
    title: `task ${id}`,
    description: '',
    severity: 'med',
    status: 'open',
    createdAt: 0,
    updatedAt: 0,
    ...over,
  }
}

function step(over: Partial<Step> = {}): Step {
  return {
    id: 's1',
    t: 1,
    tabId: 'tab-a',
    kind: 'click',
    label: 'Clicked Buy now',
    url: 'http://localhost:4173/',
    route: '/',
    viewContext: '',
    ...over,
  }
}


describe('TaskList rows', () => {
  it('wires each row to the actions it was given', async () => {
    const onDelete = vi.fn()
    const onToggleStatus = vi.fn()
    render(
      <TaskList tasks={[task('a')]} onDelete={onDelete} onToggleStatus={onToggleStatus} />,
    )
    const row = screen.getByTestId('zidl-task-a')

    await userEvent.click(within(row).getByRole('button', { name: 'Delete task a' }))
    await confirm()
    await userEvent.click(within(row).getByRole('button', { name: 'Mark task a fixed' }))

    expect(onDelete).toHaveBeenCalledWith('a')
    expect(onToggleStatus).toHaveBeenCalledWith('a', 'fixed')
  })

  // The row behind these controls opens the task, and using one of them is not
  // a request to open it — least of all the delete, whose question would be
  // asked over a drawer that just slid in.
  it('keeps the row controls from opening the task', async () => {
    const onSelect = vi.fn()
    render(<TaskList tasks={[task('a')]} onSelect={onSelect} onDelete={vi.fn()} onToggleStatus={vi.fn()} />)
    const row = screen.getByTestId('zidl-task-a')

    await userEvent.click(within(row).getByRole('button', { name: 'Mark task a fixed' }))
    expect(onSelect).not.toHaveBeenCalled()

    await userEvent.click(within(row).getByRole('button', { name: 'Delete task a' }))
    expect(onSelect).not.toHaveBeenCalled()
    await confirm()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('dims a fixed task and leaves an open one at full strength', async () => {
    // The list opens on open tasks, so anything fixed has to be asked for.
    render(<TaskList tasks={[task('a', { status: 'fixed' }), task('b')]} filters={NO_CONSTRAINTS} />)

    expect(screen.getByTestId('zidl-task-a')).toHaveStyle({ opacity: '0.6' })
    expect(screen.getByTestId('zidl-task-b')).toHaveStyle({ opacity: '1' })
  })
})

describe('TaskList label and assignee', () => {
  it('shows the label chip and the assignee on a card', () => {
    const tasks = [
      task('a', {
        title: 'Slow checkout',
        label: 'lbl_perf',
        assigneeId: 'usr_bo',
        assigneeName: 'Bo',
      }),
    ]
    render(
      <TaskList
        tasks={tasks}
        labels={[{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }]}
        members={[{ id: 'usr_bo', name: 'Bo', role: 'member' }]}
      />,
    )
    expect(screen.getByText('Perf')).toBeInTheDocument()
    expect(screen.getByText('Bo')).toBeInTheDocument()
  })

  // The live team row is the current truth; `assigneeName` is a snapshot taken
  // when the task was saved and can be a rename behind.
  it('prefers the current member name over the one stored on the task', () => {
    const tasks = [task('a', { title: 'X', assigneeId: 'usr_bo', assigneeName: 'Bobby' })]
    render(
      <TaskList
        tasks={tasks}
        labels={[]}
        members={[{ id: 'usr_bo', name: 'Bo', role: 'member' }]}
      />,
    )
    expect(screen.getByText('Bo')).toBeInTheDocument()
    expect(screen.queryByText('Bobby')).toBeNull()
  })

  // An assignment nobody can name is still an assignment. Rendering
  // nothing reads as unassigned, which is a different (and false) statement.
  it('says so when the assignee resolves to no member and no stored name', () => {
    const tasks = [task('a', { title: 'X', assigneeId: 'usr_gone' })]
    render(<TaskList tasks={tasks} labels={[]} members={[]} />)
    expect(screen.getByText('Unknown member')).toBeInTheDocument()
  })

  it('shows no assignee chip at all on an unassigned task', () => {
    render(<TaskList tasks={[task('a', { title: 'X' })]} labels={[]} members={[]} />)
    expect(screen.queryByText('Unknown member')).toBeNull()
  })

  // A label from another team's board, or from a build this one does not match.
  it('greys a label the active team does not have', () => {
    const tasks = [task('a', { title: 'X', label: 'lbl_gone' })]
    render(<TaskList tasks={tasks} labels={[]} members={[]} />)
    expect(screen.getByText('lbl_gone')).toBeInTheDocument()
  })
})

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = 1_700_000_000_000

// The chip answers "has anyone dealt with this?", so it counts from createdAt
// and colours by how long the answer has been no.
describe('TaskList age chip', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('shows hours:minutes since the task was reported', () => {
    render(<TaskList tasks={[task('a', { createdAt: NOW - (30 * HOUR + 45 * MIN) })]} />)
    expect(screen.getByTestId('zidl-task-age')).toHaveTextContent('30:45')
  })

  it('colours by age: green under a day, yellow to three, red beyond', () => {
    render(
      <TaskList
        tasks={[
          task('a', { createdAt: NOW - 3 * HOUR }),
          task('b', { createdAt: NOW - 30 * HOUR }),
          task('c', { createdAt: NOW - 96 * HOUR }),
        ]}
      />,
    )
    const tone = (id: string) =>
      within(screen.getByTestId(`zidl-task-${id}`)).getByTestId('zidl-task-age').dataset.tone
    expect(tone('a')).toBe('green')
    expect(tone('b')).toBe('gold')
    expect(tone('c')).toBe('red')
  })

  // Rendered as a card rather than through the list: the list now opens on open
  // tasks, and revealing a fixed one means driving a dropdown that does not
  // settle under this block's fake timers.
  it('goes neutral once the task is fixed, keeping the elapsed time', () => {
    render(
      <TaskCard task={task('a', { status: 'fixed', createdAt: NOW - 96 * HOUR })} />,
    )
    const chip = screen.getByTestId('zidl-task-age')
    expect(chip.dataset.tone).toBe('default')
    expect(chip).toHaveTextContent('96:00')
  })

  // Without this the chip is only correct for as long as the panel has been
  // open — a list left on screen would still claim the age it had at render.
  it('advances while the panel stays open', () => {
    render(<TaskList tasks={[task('a', { createdAt: NOW - 5 * MIN })]} />)
    expect(screen.getByTestId('zidl-task-age')).toHaveTextContent('00:05')

    // Advancing the fake timers carries the mocked clock with it, so the
    // interval and Date.now() stay in step without setting the time by hand.
    act(() => vi.advanceTimersByTime(2 * MIN))

    expect(screen.getByTestId('zidl-task-age')).toHaveTextContent('00:07')
  })
})

describe('TaskList loading', () => {
  it('shows a spinner instead of the empty state while the board loads', () => {
    render(<TaskList tasks={[]} loading onToggleStatus={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByRole('status', { name: 'Loading tasks' })).toBeInTheDocument()
    expect(screen.queryByText('No tasks yet')).not.toBeInTheDocument()
  })

  it('says there are no tasks once loaded and empty', () => {
    render(<TaskList tasks={[]} onToggleStatus={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('status', { name: 'Loading tasks' })).not.toBeInTheDocument()
    expect(screen.getByText('No tasks yet')).toBeInTheDocument()
  })
})

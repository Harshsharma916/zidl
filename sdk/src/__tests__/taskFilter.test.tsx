import { describe, it, expect, vi } from 'vitest'
import { useState, type ComponentProps } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Task } from '@common/session'
import type { Label } from '@common/labels'
import TaskList from '../components/DevScribePanel/modules/Tasks/TaskList'
import TaskFilters from '../components/DevScribePanel/modules/Tasks/TaskFilters'
import {
  activeFilterCount,
  applyTaskFilters,
  EMPTY_FILTERS,
  NO_CONSTRAINTS,
  filterableLabels,
  sortTasks,
  type TaskFilterState,
} from '../components/DevScribePanel/modules/Tasks/utils/taskFilter'

/** The filter icon and the list sharing state, as the panel wires them. */
function FilteredList(props: ComponentProps<typeof TaskList>) {
  const [filters, setFilters] = useState<TaskFilterState>(EMPTY_FILTERS)
  const [open, setOpen] = useState(false)
  return (
    <>
      <TaskFilters
        value={filters}
        onChange={setFilters}
        labels={props.labels}
        open={open}
        onOpenChange={setOpen}
        meId={props.meId}
      />
      <TaskList {...props} filters={filters} onFiltersChange={setFilters} />
    </>
  )
}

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

describe('applyTaskFilters', () => {
  const tasks = [
    task('bug-open', { label: 'bug' }),
    task('feat-open', { label: 'feature' }),
    task('design-fixed', { label: 'design', status: 'fixed' }),
    task('unlabelled', {}),
  ]

  // The list opens on what still needs attention, so the starting filter is a
  // constraint — NO_CONSTRAINTS is the one that means "everything".
  it('starts on the open tasks, and drops the constraint on demand', () => {
    expect(applyTaskFilters(tasks, EMPTY_FILTERS).map((t) => t.id)).toEqual([
      'bug-open',
      'feat-open',
      'unlabelled',
    ])
    expect(applyTaskFilters(tasks, NO_CONSTRAINTS)).toHaveLength(4)
  })

  it('narrows by status', () => {
    expect(applyTaskFilters(tasks, { ...EMPTY_FILTERS, status: 'fixed' }).map((t) => t.id)).toEqual(
      ['design-fixed'],
    )
  })

  // Unticking the last box has to mean "no label constraint" — the alternative
  // is a list that empties itself and looks broken.
  it('reads an empty label list as no constraint, not as nothing', () => {
    expect(applyTaskFilters(tasks, { ...NO_CONSTRAINTS, labels: [] })).toHaveLength(4)
  })

  it('ORs the labels within the group', () => {
    expect(
      applyTaskFilters(tasks, { ...EMPTY_FILTERS, labels: ['bug', 'feature'] }).map((t) => t.id),
    ).toEqual(['bug-open', 'feat-open', 'unlabelled'])
  })

  it('ANDs status against labels', () => {
    expect(
      applyTaskFilters(tasks, { ...EMPTY_FILTERS, status: 'fixed', labels: ['design', 'bug'] }).map((t) => t.id),
    ).toEqual(['design-fixed'])
  })

  // An unlabelled task renders as the default label everywhere else, so
  // filtering by that label has to find it.
  it('filters an unlabelled task as the default label', () => {
    expect(applyTaskFilters(tasks, { ...EMPTY_FILTERS, labels: ['bug'] }).map((t) => t.id)).toEqual([
      'bug-open',
      'unlabelled',
    ])
  })
})

describe('activeFilterCount', () => {
  it('counts labels, and status only once moved off open', () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTERS, status: 'fixed' })).toBe(1)
    expect(activeFilterCount({ ...EMPTY_FILTERS, labels: ['bug', 'design'] })).toBe(2)
  })
})

describe('filterableLabels', () => {
  it('offers the built-ins, then the team’s own', () => {
    const custom: Label[] = [{ id: 'perf', name: 'Perf', color: '#13c2c2' }]
    expect(filterableLabels(custom).map((l) => l.id)).toEqual(['bug', 'feature', 'design', 'perf'])
  })
})

describe('task list controls', () => {
  const tasks = [
    task('a', { label: 'bug', title: 'cart total wrong' }),
    task('b', { label: 'feature', title: 'add dark mode' }),
    task('c', { label: 'design', status: 'fixed', title: 'spacing off' }),
  ]

  it('filters by status from inside the filter dropdown', async () => {
    render(<FilteredList tasks={tasks} />)
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    await userEvent.click(within(screen.getByTestId('zidl-task-filters')).getByText('Fixed'))

    expect(screen.getByTestId('zidl-task-c')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-task-a')).toBeNull()
  })

  it('keeps the filters behind the icon until asked', async () => {
    render(<FilteredList tasks={tasks} />)
    expect(screen.queryByTestId('zidl-task-filters')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const panel = screen.getByTestId('zidl-task-filters')
    expect(within(panel).getByRole('checkbox', { name: /bug/i })).toBeInTheDocument()
  })

  it('narrows the list by label and offers the team’s own labels', async () => {
    render(
      <FilteredList
        tasks={tasks}
       
        labels={[{ id: 'perf', name: 'Perf', color: '#13c2c2' }]}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const panel = screen.getByTestId('zidl-task-filters')
    expect(within(panel).getByRole('checkbox', { name: /perf/i })).toBeInTheDocument()

    await userEvent.click(within(panel).getByRole('checkbox', { name: /feature/i }))

    expect(screen.getByTestId('zidl-task-b')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-task-a')).toBeNull()
    expect(screen.queryByTestId('zidl-task-c')).toBeNull()
  })

  // The count is what tells you the collapsed panel is still doing something.
  it('badges the number of chosen labels, and clears them on demand', async () => {
    render(<FilteredList tasks={tasks} />)
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const panel = screen.getByTestId('zidl-task-filters')
    await userEvent.click(within(panel).getByRole('checkbox', { name: /bug/i }))
    await userEvent.click(within(panel).getByRole('checkbox', { name: /design/i }))

    expect(screen.getByTitle('2')).toBeInTheDocument()

    await userEvent.click(within(panel).getByRole('button', { name: /clear/i }))
    expect(screen.getByTestId('zidl-task-b')).toBeInTheDocument()
  })

  it('Clear resets status as well as labels', async () => {
    render(<FilteredList tasks={tasks} />)
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const panel = screen.getByTestId('zidl-task-filters')
    expect(within(panel).queryByRole('button', { name: /clear/i })).toBeNull()
    await userEvent.click(within(panel).getByText('Fixed'))
    expect(screen.queryByTestId('zidl-task-a')).toBeNull()

    await userEvent.click(within(panel).getByRole('button', { name: /clear/i }))
    expect(screen.getByTestId('zidl-task-a')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-task-c')).toBeNull()
  })

  // "No tasks yet" over a list that filters hid reads as lost work.
  it('distinguishes an empty list from one the filters emptied', async () => {
    const { rerender } = render(<FilteredList tasks={[]} />)
    expect(screen.getByText('No tasks yet')).toBeInTheDocument()

    rerender(<FilteredList tasks={[task('a', { label: 'bug' })]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    await userEvent.click(
      within(screen.getByTestId('zidl-task-filters')).getByRole('checkbox', { name: /feature/i }),
    )

    expect(screen.getByText('No tasks match these filters')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(screen.getByTestId('zidl-task-a')).toBeInTheDocument()
  })

  // The dropdown is controlled, and antd keeps a closed popup MOUNTED but
  // hidden — so "is it in the DOM" cannot answer whether it is open. The
  // contract that can be asserted is the one this component owns: the trigger
  // reports the state it wants, both ways.
  it('reports open and closed from the trigger, rather than owning the state', async () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <TaskFilters
        value={EMPTY_FILTERS}
        onChange={vi.fn()}
        open={false}
        onOpenChange={onOpenChange}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    // antd calls this as (open, info); only the first argument is the contract.
    expect(onOpenChange.mock.lastCall?.[0]).toBe(true)

    rerender(
      <TaskFilters
        value={EMPTY_FILTERS}
        onChange={vi.fn()}
        open
        onOpenChange={onOpenChange}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(onOpenChange.mock.lastCall?.[0]).toBe(false)
  })
})

describe('assignee filtering', () => {
  const ME = 'usr_me'
  const mine = task('mine', { assigneeId: ME })
  const theirs = task('theirs', { assigneeId: 'usr_priya' })
  const nobodys = task('nobodys')
  const all = [mine, theirs, nobodys]

  const ids = (r: Task[]) => r.map((t) => t.id)

  it("hides other people's tasks and keeps unassigned ones", () => {
    expect(ids(applyTaskFilters(all, EMPTY_FILTERS, ME))).toEqual(['mine', 'nobodys'])
  })

  it('shows everything once showAll is on', () => {
    expect(ids(applyTaskFilters(all, { ...EMPTY_FILTERS, showAll: true }, ME))).toEqual([
      'mine',
      'theirs',
      'nobodys',
    ])
  })

  // Nothing to compare against, so the filter must not invent an answer — a
  // panel with no "You" chosen would otherwise show only unassigned tasks.
  it('is inert when no "You" has been chosen', () => {
    expect(ids(applyTaskFilters(all, EMPTY_FILTERS, null))).toEqual(all.map((t) => t.id))
    expect(ids(applyTaskFilters(all, EMPTY_FILTERS))).toEqual(all.map((t) => t.id))
  })

  it('still ANDs with the other groups', () => {
    const fixedTheirs = task('fixedTheirs', { assigneeId: 'usr_priya', status: 'fixed' })
    const fixedMine = task('fixedMine', { assigneeId: ME, status: 'fixed' })
    const got = applyTaskFilters([...all, fixedTheirs, fixedMine], { ...EMPTY_FILTERS, status: 'fixed' }, ME)
    expect(ids(got)).toEqual(['fixedMine'])
  })

  // Choosing "You" in Settings switches mine-only on; that is setup, not a
  // filter the reader applied, so it never shows on the badge.
  it('does not count the mine-only default on the badge', () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTERS, showAll: true })).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTERS, labels: ['bug'] })).toBe(1)
  })
})

describe('the assignee checkbox', () => {
  const ME = 'usr_me'

  it('adds no badge to the filter icon once a "You" is chosen', () => {
    const { container } = render(
      <TaskFilters value={EMPTY_FILTERS} onChange={vi.fn()} open={false} onOpenChange={vi.fn()} meId={ME} />,
    )
    expect(container.querySelector('.ant-badge-count')).toBeNull()
  })

  it('is offered only once a "You" has been chosen', () => {
    const { rerender } = render(
      <TaskFilters value={EMPTY_FILTERS} onChange={vi.fn()} open onOpenChange={vi.fn()} />,
    )
    expect(screen.queryByRole('checkbox', { name: /show all tasks/i })).not.toBeInTheDocument()

    rerender(
      <TaskFilters value={EMPTY_FILTERS} onChange={vi.fn()} open onOpenChange={vi.fn()} meId={ME} />,
    )
    expect(screen.getByRole('checkbox', { name: /show all tasks/i })).toBeInTheDocument()
  })

  it('reports the toggle without owning it', async () => {
    const onChange = vi.fn()
    render(
      <TaskFilters value={EMPTY_FILTERS} onChange={onChange} open onOpenChange={vi.fn()} meId={ME} />,
    )
    await userEvent.click(screen.getByRole('checkbox', { name: /show all tasks/i }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showAll: true }))
  })
})

describe('TaskList assignee filtering', () => {
  const ME = 'usr_me'

  it("opens on your own tasks and reveals a teammate's on demand", async () => {
    render(
      <FilteredList
        tasks={[task('a', { assigneeId: ME }), task('b', { assigneeId: 'usr_priya' })]}
        meId={ME}
      />,
    )
    expect(screen.getByTestId('zidl-task-a')).toBeInTheDocument()
    expect(screen.queryByTestId('zidl-task-b')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    await userEvent.click(
      within(screen.getByTestId('zidl-task-filters')).getByRole('checkbox', {
        name: /show all tasks/i,
      }),
    )
    expect(screen.getByTestId('zidl-task-b')).toBeInTheDocument()
  })

  // Clearing means "no constraints at all". Resetting to mine-only would leave
  // a list emptied by the assignee filter just as empty, and the button would
  // read as broken.
  it('clearing filters also drops the assignee constraint', async () => {
    render(<FilteredList tasks={[task('b', { assigneeId: 'usr_priya' })]} meId={ME} />)
    expect(screen.getByText('No tasks match these filters')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(screen.getByTestId('zidl-task-b')).toBeInTheDocument()
  })
})

describe('sortTasks', () => {
  const a = task('a', { createdAt: 1, severity: 'low' })
  const b = task('b', { createdAt: 3, severity: 'critical' })
  const c = task('c', { createdAt: 2, severity: 'critical' })
  const ids = (ts: Task[]) => ts.map((t) => t.id)

  it('defaults to newest first', () => {
    expect(EMPTY_FILTERS.sort).toBe('newest')
  })

  it('sorts by severity, newest first within a level', () => {
    expect(ids(sortTasks([a, c, b], 'severity'))).toEqual(['b', 'c', 'a'])
  })

  it('sorts newest and oldest by when the task was filed', () => {
    expect(ids(sortTasks([a, b, c], 'newest'))).toEqual(['b', 'c', 'a'])
    expect(ids(sortTasks([b, a, c], 'oldest'))).toEqual(['a', 'c', 'b'])
  })

  it('keeps the sort when filters are cleared', async () => {
    const onChange = vi.fn()
    render(
      <TaskFilters value={{ ...EMPTY_FILTERS, status: 'all', sort: 'oldest' }} onChange={onChange} open onOpenChange={() => {}} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_FILTERS, sort: 'oldest' })
  })
})

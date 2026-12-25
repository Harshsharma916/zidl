import { describe, it, expect } from 'vitest'
import {
  BUILTIN_LABELS,
  DEFAULT_LABEL_ID,
  UNKNOWN_LABEL_COLOR,
  isBuiltinLabelId,
  resolveLabel,
  type Label,
} from '../labels'

const custom: Label[] = [{ id: 'lbl_perf', name: 'Perf', color: '#13c2c2' }]

describe('resolveLabel', () => {
  it('resolves a built-in by id', () => {
    expect(resolveLabel('feature', [])).toEqual({
      id: 'feature',
      name: 'Feature',
      color: '#52c41a',
    })
  })

  it('resolves a team custom label', () => {
    expect(resolveLabel('lbl_perf', custom)).toEqual(custom[0])
  })

  it('defaults an absent id to the bug label', () => {
    expect(resolveLabel(undefined, custom).id).toBe(DEFAULT_LABEL_ID)
  })

  // A task can arrive from a board whose label was created on another team, or
  // from a build carrying a label this one does not have. Rendering it as grey
  // is honest; relabelling it 'bug' would be a lie and returning null would put
  // a crash between the tester and their own data.
  it('renders an unknown id as a grey label named by the raw id', () => {
    expect(resolveLabel('lbl_gone', custom)).toEqual({
      id: 'lbl_gone',
      name: 'lbl_gone',
      color: UNKNOWN_LABEL_COLOR,
    })
  })

  it('lets a built-in win over a custom label that collides with its id', () => {
    const shadow: Label[] = [{ id: 'bug', name: 'Not a bug', color: '#000000' }]
    expect(resolveLabel('bug', shadow).name).toBe('Bug')
  })

  it('knows which ids are built in', () => {
    expect(isBuiltinLabelId('design')).toBe(true)
    expect(isBuiltinLabelId('lbl_perf')).toBe(false)
  })

  it('ships exactly the three built-ins the spec names', () => {
    expect(BUILTIN_LABELS.map((l) => l.id)).toEqual(['bug', 'feature', 'design'])
  })
})

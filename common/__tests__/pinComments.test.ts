import { describe, it, expect } from 'vitest'
import { applyToBoard, applyToLocal, liveBoard } from '../board'
import { createPinComment, createSession, type Pin } from '../session'

const pin: Pin = { locator: '#a', locatorMethod: 'css', xNorm: 0, yNorm: 0, captureW: 1, captureH: 1 }
const empty = () => createSession({ target: 'x', targetKind: 'localhost' })

describe('pin comment merge', () => {
  it('unions replies by id and keeps the incoming root', () => {
    const c = createPinComment({ route: '/', pin, text: 'old' })
    const base = applyToBoard(empty(), { pinComments: [{ ...c, replies: [{ id: 'a', text: 'a', createdAt: 1 }] }] })
    const next = applyToBoard(base, {
      pinComments: [{ ...c, text: 'new', replies: [{ id: 'b', text: 'b', createdAt: 2 }] }],
    })
    expect(next.pinComments?.[0].text).toBe('new')
    expect(next.pinComments?.[0].replies?.map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('keeps tombstones on the board and drops them locally', () => {
    const c = createPinComment({ route: '/', pin, text: 'x' })
    const dead = { ...c, deletedAt: 5 }
    expect(applyToBoard(empty(), { pinComments: [dead] }).pinComments).toHaveLength(1)
    expect(applyToLocal(empty(), { pinComments: [dead] }).pinComments).toHaveLength(0)
    expect(liveBoard({ ...empty(), pinComments: [dead] }).pinComments).toHaveLength(0)
  })

  it('reads a board saved before comments existed', () => {
    const { pinComments: _gone, ...old } = { ...empty(), pinComments: undefined }
    expect(applyToBoard(old, {}).pinComments).toEqual([])
  })
})

import { describe, it, expect } from 'vitest'
import { drawingKey, queueKey } from '../board'

const NUL = String.fromCharCode(0)

describe('drawingKey', () => {
  it('joins route and viewContext with a NUL', () => {
    expect(drawingKey({ route: '/checkout', viewContext: 'modal' })).toBe(`/checkout${NUL}modal`)
  })

  it('treats an absent viewContext as the base surface', () => {
    expect(drawingKey({ route: '/checkout' })).toBe(`/checkout${NUL}`)
  })

  // A route can contain spaces and slashes; only NUL is impossible. This is the
  // whole reason the separator is what it is.
  it('does not collide when a route contains the characters a naive separator would use', () => {
    const a = drawingKey({ route: '/a b', viewContext: 'c' })
    const b = drawingKey({ route: '/a', viewContext: 'b c' })
    expect(a).not.toBe(b)
  })
})

describe('queueKey', () => {
  it('scopes a surface to its project', () => {
    expect(queueKey('p1', `/x${NUL}`)).toBe(`p1${NUL}/x${NUL}`)
  })

  it('keeps the same surface in two projects distinct', () => {
    expect(queueKey('p1', `/x${NUL}`)).not.toBe(queueKey('p2', `/x${NUL}`))
  })
})

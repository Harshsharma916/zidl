import { describe, it, expect } from 'vitest'
import { slimScene } from '@common/scene'
import { fattenScene } from '../components/Excalidraw/utils/fattenScene'

function el(over: Record<string, unknown> = {}) {
  return {
    id: 'el1', type: 'rectangle',
    x: 10, y: 20, width: 30, height: 40, angle: 0,
    strokeColor: '#000', backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100,
    seed: 12345, version: 7, versionNonce: 98765, index: 'a0', isDeleted: false,
    groupIds: [], frameId: null, roundness: null, boundElements: null,
    link: null, locked: false,
    // noise that must not survive
    updated: 1730000000000, customData: { big: 'x'.repeat(500) },
    ...over,
  }
}

describe('fattenScene', () => {
  it('restores fields the whitelist dropped', () => {
    const out = fattenScene(slimScene({ elements: [el()] }))
    const [e] = out.elements as Record<string, unknown>[]
    expect(e.updated).toBeTypeOf('number')
    expect(e.id).toBe('el1')
    expect(e.version).toBe(7)
  })

  it('round-trips without changing the sync fields', () => {
    const before = el({ version: 3, versionNonce: 11, isDeleted: true, seed: 42 })
    const [after] = fattenScene(slimScene({ elements: [before] })).elements as Record<string, unknown>[]
    expect(after.version).toBe(3)
    expect(after.versionNonce).toBe(11)
    expect(after.isDeleted).toBe(true)
    expect(after.seed).toBe(42)
  })
})

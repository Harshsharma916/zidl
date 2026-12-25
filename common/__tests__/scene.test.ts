import { describe, it, expect } from 'vitest'
import { slimScene, SYNC_FIELDS } from '../scene'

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

describe('slimScene', () => {
  it('keeps every sync-critical field', () => {
    const [out] = slimScene({ elements: [el()] }).elements as Record<string, unknown>[]
    for (const f of SYNC_FIELDS) expect(out).toHaveProperty(f)
    expect(out.version).toBe(7)
    expect(out.versionNonce).toBe(98765)
    expect(out.seed).toBe(12345)
  })

  // The failure this guards is total: Excalidraw erases by soft-deleting, so a
  // dropped isDeleted brings every erased stroke back for everyone.
  it('preserves isDeleted on an erased element', () => {
    const [out] = slimScene({ elements: [el({ isDeleted: true, version: 9 })] })
      .elements as Record<string, unknown>[]
    expect(out.isDeleted).toBe(true)
    expect(out.version).toBe(9)
  })

  it('drops updated and customData', () => {
    const [out] = slimScene({ elements: [el()] }).elements as Record<string, unknown>[]
    expect(out).not.toHaveProperty('updated')
    expect(out).not.toHaveProperty('customData')
  })

  it('keeps points and lastCommittedPoint on a linear element', () => {
    const line = el({ id: 'l1', type: 'line', points: [[0, 0], [5, 5]], lastCommittedPoint: [5, 5] })
    const [out] = slimScene({ elements: [line] }).elements as Record<string, unknown>[]
    expect(out.points).toEqual([[0, 0], [5, 5]])
    expect(out.lastCommittedPoint).toEqual([5, 5])
  })

  it('keeps pressures and simulatePressure on freedraw', () => {
    const fd = el({ id: 'f1', type: 'freedraw', points: [[0, 0]], pressures: [0.5], simulatePressure: true })
    const [out] = slimScene({ elements: [fd] }).elements as Record<string, unknown>[]
    expect(out.pressures).toEqual([0.5])
    expect(out.simulatePressure).toBe(true)
  })

  it('keeps binding and arrowhead fields on an arrow', () => {
    const arrow = el({
      id: 'a1', type: 'arrow', points: [[0, 0], [1, 1]],
      startBinding: { elementId: 'el1', focus: 0, gap: 1 }, endBinding: null,
      startArrowhead: null, endArrowhead: 'arrow',
    })
    const [out] = slimScene({ elements: [arrow] }).elements as Record<string, unknown>[]
    expect(out.startBinding).toEqual({ elementId: 'el1', focus: 0, gap: 1 })
    expect(out.endArrowhead).toBe('arrow')
  })

  it('keeps the text fields on a text element', () => {
    const text = el({
      id: 't1', type: 'text', text: 'hi', originalText: 'hi',
      fontSize: 20, fontFamily: 1, textAlign: 'left', verticalAlign: 'top',
      containerId: null, lineHeight: 1.25,
    })
    const [out] = slimScene({ elements: [text] }).elements as Record<string, unknown>[]
    expect(out.text).toBe('hi')
    expect(out.fontSize).toBe(20)
    expect(out.containerId).toBeNull()
  })

  it('drops orphaned files entries and keeps only the viewport appState keys', () => {
    const out = slimScene({
      elements: [el()],
      files: { fid: { dataURL: 'data:image/png;base64,AAAA' } },
      appState: { scrollX: 5, scrollY: 6, zoom: { value: 1 }, viewBackgroundColor: '#fff', cursorButton: 'up' },
    })
    expect(out.files).toEqual({})
    expect(out.appState).toEqual({ scrollX: 5, scrollY: 6, zoom: { value: 1 }, viewBackgroundColor: '#fff' })
  })

  it('keeps a files entry referenced by a surviving image element', () => {
    const image = el({ id: 'i1', type: 'image', fileId: 'f1', scale: [1, 1] })
    const out = slimScene({
      elements: [image],
      files: { f1: { dataURL: 'data:image/png;base64,AAAA' } },
    })
    expect(out.files).toEqual({ f1: { dataURL: 'data:image/png;base64,AAAA' } })
  })

  it('drops a files entry no surviving element references', () => {
    const image = el({ id: 'i1', type: 'image', fileId: 'f1', scale: [1, 1] })
    const out = slimScene({
      elements: [image],
      files: {
        f1: { dataURL: 'data:image/png;base64,AAAA' },
        stale: { dataURL: 'data:image/png;base64,BBBB' },
      },
    })
    expect(out.files).toEqual({ f1: { dataURL: 'data:image/png;base64,AAAA' } })
    expect(out.files).not.toHaveProperty('stale')
  })

  it('is a no-op on a scene with no elements', () => {
    expect(slimScene({ elements: [] }).elements).toEqual([])
  })
})

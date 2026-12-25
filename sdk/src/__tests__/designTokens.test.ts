import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { RADIUS, RADIUS_LG, RADIUS_VARS } from '@/utils/designTokens'

const css = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const block = (text: string, selector: string) => {
  const start = text.indexOf(`${selector} {`)
  return text.slice(start, text.indexOf('}', start))
}

describe('design tokens', () => {
  it('matches Excalidraw: 6px controls, 8px surfaces', () => {
    expect(RADIUS).toBe(6)
    expect(RADIUS_LG).toBe(8)
    expect(RADIUS_VARS).toEqual({ '--ds-radius': '6px', '--ds-radius-lg': '8px' })
  })

  it('pins the panel and rail flush to the full height of the right edge, square', () => {
    const overlay = css('../components/DevScribePanel/DevScribeOverlay.module.css')
    for (const selector of ['.panel', '.rail']) {
      const b = block(overlay, selector)
      expect(b).toMatch(/top: 0;/)
      expect(b).toMatch(/right: 0;/)
      expect(b).toMatch(/bottom: 0;/)
      expect(b).toMatch(/border-radius: 0;/)
      expect(b).toMatch(/border-left: 1px solid var\(--border\);/)
    }
  })

  it('keeps the launcher a pill, not the 8px surface token', () => {
    const button = css('../components/ui/DevScribeButton/DevScribeButton.module.css')
    expect(button).toMatch(/border-radius: 26px/)
    expect(button).not.toMatch(/border-radius: var\(--ds-radius-lg\);/)
  })
})

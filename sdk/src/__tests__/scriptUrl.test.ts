import { describe, it, expect } from 'vitest'
import { siblingScriptUrl, setEmbedScriptSrc } from '../utils/scriptUrl'

function docWithScript(src: string | undefined): Document {
  return { currentScript: src ? { src } : null } as unknown as Document
}

describe('siblingScriptUrl', () => {
  it('derives a sibling file URL from the running script src', () => {
    const doc = docWithScript('https://cdn.example.com/zidl/embed.js')
    expect(siblingScriptUrl(doc, 'excalidraw.js')).toBe('https://cdn.example.com/zidl/excalidraw.js')
  })

  it('ignores a query string on embed.js', () => {
    const doc = docWithScript('https://cdn.example.com/zidl/embed.js?v=3')
    expect(siblingScriptUrl(doc, 'excalidraw.js')).toBe('https://cdn.example.com/zidl/excalidraw.js')
  })

  it('returns null when there is no current script src', () => {
    expect(siblingScriptUrl(docWithScript(undefined), 'excalidraw.js')).toBeNull()
  })

  it('uses the captured embed src when document.currentScript is null', () => {
    setEmbedScriptSrc('https://cdn.example.com/zidl/embed.js')
    const doc = { currentScript: null } as unknown as Document
    expect(siblingScriptUrl(doc, 'excalidraw.js')).toBe('https://cdn.example.com/zidl/excalidraw.js')
    setEmbedScriptSrc(null) // reset so other tests fall back to doc.currentScript
  })
})

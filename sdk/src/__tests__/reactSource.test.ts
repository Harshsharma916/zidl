import { describe, it, expect } from 'vitest'
import { findReactSource } from '@/components/DevScribePanel/modules/PinCapture/utils/reactSource'

// findReactSource calls doc.elementFromPoint; jsdom returns null by default, so
// stub it to hand back the element we want resolved.
function docReturning(el: Element | null): Document {
  return { elementFromPoint: () => el } as unknown as Document
}

describe('findReactSource — build-time data attributes', () => {
  it('reads react-dev-inspector data-inspector-* attributes', () => {
    const el = document.createElement('button')
    el.setAttribute('data-inspector-relative-path', 'src/Checkout.tsx')
    el.setAttribute('data-inspector-line', '42')
    el.setAttribute('data-inspector-column', '7')
    el.setAttribute('data-inspector-component', 'Checkout')
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1)).toMatchObject({
      found: true,
      fileName: 'src/Checkout.tsx',
      lineNumber: 42,
      columnNumber: 7,
      componentName: 'Checkout',
    })
    el.remove()
  })

  it('parses a custom data-zidl-source="file:line:col"', () => {
    const el = document.createElement('div')
    el.setAttribute('data-zidl-source', 'app/page.tsx:10:3')
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1)).toMatchObject({
      found: true,
      fileName: 'app/page.tsx',
      lineNumber: 10,
      columnNumber: 3,
    })
    el.remove()
  })

  it('walks up to an ancestor carrying the source attribute', () => {
    const parent = document.createElement('section')
    parent.setAttribute('data-inspector-relative-path', 'src/Panel.tsx')
    parent.setAttribute('data-inspector-line', '5')
    const child = document.createElement('span')
    parent.appendChild(child)
    document.body.appendChild(parent)

    expect(findReactSource(docReturning(child), 1, 1)).toMatchObject({
      found: true,
      fileName: 'src/Panel.tsx',
      lineNumber: 5,
    })
    parent.remove()
  })

  it('ignores node_modules paths in the data attribute', () => {
    const el = document.createElement('div')
    el.setAttribute('data-inspector-relative-path', 'node_modules/antd/es/button.js')
    el.setAttribute('data-inspector-line', '1')
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1).found).toBe(false)
    el.remove()
  })

  it('returns not-found when there is no source attribute and no React fiber', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1).found).toBe(false)
    el.remove()
  })
})

// A host build stamping the pre-rename attribute keeps resolving source until
// they change it — the rename is ours, not theirs.
describe('pre-rename source attribute', () => {
  it('parses data-zild-source', () => {
    const el = document.createElement('div')
    el.setAttribute('data-zild-source', 'app/old.tsx:42:7')
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1)).toMatchObject({
      found: true,
      fileName: 'app/old.tsx',
      lineNumber: 42,
      columnNumber: 7,
    })
    el.remove()
  })
})

// Names a minifier produced. Not writable by declaration (`function 0` is not
// an identifier), which is exactly why the real one reaches us as `.name`.
function minifiedComponent(name: string): () => null {
  const fn = () => null
  Object.defineProperty(fn, 'name', { value: name })
  return fn
}

function attachFiber(el: Element, fiber: unknown): Element {
  ;(el as unknown as Record<string, unknown>)['__reactFiber$test'] = fiber
  return el
}

// A production bundle ships no `_debugSource` (React 18) and no `_debugStack`
// (React 19), so no file can ever be found — and every name left on the tree
// has been through the minifier. Reporting one of those puts a token like `0`
// or `Dd` where the reader expects a source location.
describe('findReactSource — production builds', () => {
  it('reports no component name when React shipped no debug info', () => {
    const el = document.createElement('button')
    attachFiber(el, { type: 'button', return: { type: minifiedComponent('0'), return: null } })
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1)).toMatchObject({
      found: false,
      componentName: null,
    })
    el.remove()
  })

  it('keeps the component name when React 19 dev shipped a debug stack', () => {
    const el = document.createElement('button')
    attachFiber(el, {
      type: 'button',
      return: {
        type: function Checkout() {},
        _debugStack: { stack: 'Error\n    at Checkout (http://localhost:3000/app.js:10:5)' },
        return: null,
      },
    })
    document.body.appendChild(el)

    expect(findReactSource(docReturning(el), 1, 1)).toMatchObject({
      found: false,
      componentName: 'Checkout',
    })
    el.remove()
  })
})

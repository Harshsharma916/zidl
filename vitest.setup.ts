import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'

// antd components query matchMedia / ResizeObserver, which jsdom doesn't
// implement. Guard on `window` so this no-ops in node-environment suites (server).
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false
      },
    }) as unknown as MediaQueryList
}
if (!('ResizeObserver' in globalThis)) {
  ;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

// @excalidraw/excalidraw feature-detects canvas support at module-eval time
// (`"filter" in canvas.getContext("2d")`). jsdom's getContext is unimplemented
// and returns null, so that line throws before a single test runs. Guard on
// the real thing being absent, like the two shims above, so this never
// clobbers a genuine implementation (e.g. the `canvas` package, which jsdom
// picks up automatically when installed).
// The stub only needs to survive property probes and chained calls, not draw
// anything — real Excalidraw rendering is always mocked out in tests that use
// the DOM. Every property reads back as a function, so a data-shaped call
// like `ctx.measureText('x').width` returns a function, not a number — it
// will never throw, just silently coerce to NaN in arithmetic.
if (
  typeof window !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  !document.createElement('canvas').getContext('2d')
) {
  const canvasContextStub: unknown = new Proxy(
    {},
    { get: () => () => canvasContextStub },
  )
  HTMLCanvasElement.prototype.getContext = (() => canvasContextStub) as typeof HTMLCanvasElement.prototype.getContext
}

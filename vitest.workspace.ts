import path from 'node:path'
import { defineWorkspace } from 'vitest/config'
import react from '@vitejs/plugin-react'

const alias = {
  '@common': path.resolve(__dirname, 'common'),
  '@': path.resolve(__dirname, 'sdk/src'),
}

export default defineWorkspace([
  {
    plugins: [react()],
    resolve: { alias },
    test: {
      name: 'sdk-common',
      // Typing into the full antd form takes seconds on a busy machine.
      testTimeout: 20_000,
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./vitest.setup.ts'],
      include: ['sdk/src/**/*.test.{ts,tsx}', 'common/**/*.test.ts'],
      server: {
        // @excalidraw/excalidraw's prod bundle does a bare `import x from
        // "open-color"`, which resolves to a .json file. Left externalized,
        // Vitest hands that to Node's native ESM loader, which (unlike Vite's
        // own transform) requires a `type: "json"` import attribute and throws.
        // Inlining routes it through Vite instead, where JSON imports just work.
        deps: { inline: ['@excalidraw/excalidraw', 'open-color'] },
      },
    },
  },
  {
    resolve: { alias },
    test: {
      name: 'bridge',
      // Node built-ins only, no DOM: the bridge is a local process.
      environment: 'node',
      include: ['bridge/src/**/*.test.js'],
    },
  },
])

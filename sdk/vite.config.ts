import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// The editor is 8 MB and loads on first use, from excalidraw.js. One stray import
// anywhere in the panel would put it into every page's first download.
const noEditorInPanel = {
  name: 'no-editor-in-panel',
  enforce: 'pre' as const,
  resolveId(id: string, importer?: string) {
    if (/^@excalidraw\/excalidraw(\/|$)/.test(id)) {
      throw new Error(`${importer} imports ${id}: only the Excalidraw bundle may`)
    }
    return null
  },
}

export default defineConfig({
  resolve: {
    alias: {
      '@common': path.resolve(__dirname, '../common'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [noEditorInPanel, react()],
  build: {
    outDir: 'dist',
    // Don't wipe dist on (re)build — the excalidraw bundle is emitted by a
    // separate config, and `--watch` would otherwise delete it on every edit.
    // The `build` script clears dist once up front instead.
    emptyOutDir: false,
    // Inline the bundled Geist woff2 subsets (~85KB) as data: URIs so embed.css
    // is self-contained — no extra font requests from the host page.
    assetsInlineLimit: 256 * 1024,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/index.tsx'),
      name: 'Zild',
      formats: ['iife'],
      fileName: () => 'embed.js',
    },
    rollupOptions: { output: { assetFileNames: 'embed.[ext]' } },
  },
})

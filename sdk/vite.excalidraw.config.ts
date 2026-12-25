import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@common': path.resolve(__dirname, '../common'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: false, // keep embed.js/embed.css from the main build
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/components/Excalidraw/entry.tsx'),
      name: 'ZildExcalidrawBundle',
      formats: ['iife'],
      fileName: () => 'excalidraw.js',
    },
    rollupOptions: { output: { assetFileNames: 'excalidraw.[ext]' } },
  },
})

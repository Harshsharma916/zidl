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
    emptyOutDir: false, // keep embed.js/embed.css/excalidraw.js from the other builds
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/agent/entry.ts'),
      name: 'ZidlAgentBundle',
      formats: ['iife'],
      fileName: () => 'agent.js',
    },
    rollupOptions: { output: { assetFileNames: 'agent.[ext]' } },
  },
})

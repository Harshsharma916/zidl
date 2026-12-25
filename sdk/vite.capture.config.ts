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
    emptyOutDir: false, // keep the other builds' files
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, 'src/capture/entry.ts'),
      name: 'ZidlCaptureBundle',
      formats: ['iife'],
      fileName: () => 'capture.js',
    },
    rollupOptions: { output: { assetFileNames: 'capture.[ext]' } },
  },
})

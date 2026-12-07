import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * GitHub Pages Production Vite Configuration
 * ------------------------------------------
 * - User-level GitHub Pages (`https://sefaul-islam.github.io/`): defaults to base `'/'`.
 * - Project subpath fallback: set `VITE_BASE_PATH=/<repo-name>/` before building.
 */
function normalizeBase(raw?: string): string {
  if (!raw || raw === '/') return '/'
  const withLead = raw.startsWith('/') ? raw : `/${raw}`
  return withLead.endsWith('/') ? withLead : `${withLead}/`
}

export default defineConfig({
  base: normalizeBase(process.env.VITE_BASE_PATH),
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-three': ['three'],
          'vendor-r3f': ['@react-three/fiber', '@react-three/drei', 'meshoptimizer'],
          'vendor-motion': ['gsap', 'zustand'],
        },
      },
    },
  },
})

import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const local = {
  host: '127.0.0.1',
  strictPort: true,
  cors: false,
  headers: { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" },
  proxy: {
    '^/api/v1/metrics$': {
      target: 'http://127.0.0.1:8000',
      changeOrigin: true,
    },
  },
}

export default defineConfig({
  plugins: [react(), tailwind()],
  server: { ...local, port: 5173 },
  preview: { ...local, port: 4173 },
  test: { environment: 'jsdom' },
})

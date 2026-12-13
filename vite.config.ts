import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API service runs separately (server/); in development, forward /api to it.
const proxy = { '/api': 'http://localhost:3000' }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
})

import process from 'node:process'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api/material-preview": `http://127.0.0.1:${process.env.NOTESTREAM_API_PORT || 8000}` } },
})

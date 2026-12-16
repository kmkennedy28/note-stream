import process from 'node:process'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const env = loadEnv(process.env.NODE_ENV || 'development', import.meta.dirname + '/..', 'SUPABASE_')

export default defineConfig({
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.SUPABASE_URL || ''),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(env.SUPABASE_PUBLISHABLE_KEY || ''),
  },
  plugins: [react()],
  server: { proxy: { "/api/material-preview": `http://127.0.0.1:${process.env.NOTESTREAM_API_PORT || 8000}` } },
})

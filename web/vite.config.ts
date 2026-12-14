import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The port is fixed because Bevy apps allow this exact origin in their CORS
// headers. `strictPort` fails loudly rather than moving to another origin. It isn't
// Vite's default (5173), because any other project served there would get the same
// access to those apps.
const port = { port: 15700, strictPort: true }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: port,
  preview: port,
})

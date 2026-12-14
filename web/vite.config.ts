import { createHash } from 'node:crypto'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The port is fixed because Bevy apps allow this exact origin in their CORS
// headers. `strictPort` fails loudly rather than moving to another origin. It isn't
// Vite's default (5173), because any other project served there would get the same
// access to those apps.
const port = { port: 15700, strictPort: true }

/**
 * Adds a Content Security Policy to the built page, so that if a value from an app ever
 * did reach the page as HTML, it couldn't run scripts or load anything new. Scripts come
 * only from the bundle, plus the inline theme script by its hash. `connect-src` stays
 * open, since BRP and the Ask model server are wherever the user points them. Styles
 * allow inline ones, which React and MapLibre set on elements.
 *
 * Build only: the dev server injects inline scripts of its own for hot reloading.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'periscope-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`,
        )
        const policy = [
          "default-src 'self'",
          `script-src 'self' ${hashes.join(' ')}`,
          "worker-src 'self' blob:",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https://tiles.openfreemap.org",
          "font-src 'self' data:",
          'connect-src * data: blob:',
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ')
        // Straight after the charset, which must come first, and before any script, since
        // the policy only covers what follows it.
        const charset = '<meta charset="UTF-8" />'
        if (!html.includes(charset)) {
          throw new Error(`periscope-csp: index.html needs ${charset}`)
        }
        return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: port,
  preview: port,
})

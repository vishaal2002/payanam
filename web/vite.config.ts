/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * The faces the first screen sets text in: Mona Sans (the headline, on its width axis) and Geist
 * (everything else). Their files only get hashed names at build time, so the preload tags are
 * written here, from the bundle, rather than by hand in index.html.
 */
const CRITICAL_FONTS = [/(^|\/)mona-sans-latin-wdth-normal-[\w-]+\.woff2$/, /(^|\/)geist-latin-wght-normal-[\w-]+\.woff2$/]

function preloadCriticalFonts(): Plugin {
  let base = '/'
  return {
    name: 'payanam:preload-critical-fonts',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {})
        return CRITICAL_FONTS.map((pattern) => {
          const file = files.find((f) => pattern.test(f))
          if (!file) throw new Error(`No font file matches ${pattern}: the preload would point nowhere`)
          return {
            tag: 'link',
            attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `${base}${file}`, crossorigin: true },
            injectTo: 'head',
          }
        })
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadCriticalFonts()],
  server: { port: 5180 },
  build: {
    rolldownOptions: {
      output: {
        // Readable chunk names for the bundle report. Each group is a library that already loads
        // at the same moment as its only importers (React and Motion with the shell, the map
        // engines with the map, three.js with the 3D view), so nothing moves onto the first paint.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'motion', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/ },
            { name: 'map-engine', test: /node_modules[\\/](leaflet|maplibre-gl|@maplibre)[\\/]/ },
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
          ],
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})

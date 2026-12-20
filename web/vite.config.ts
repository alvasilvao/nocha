import { defineConfig } from 'vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import type { Plugin } from 'vite'

/**
 * Writes /offline-assets.json: every script, stylesheet and font of this build, for the service
 * worker (public/sw.js) to keep on the phone, so the app opens and every page works offline, not
 * only the ones already visited. Its `build` changes with each build that changes a file.
 */
function offlineAssets(): Plugin {
  return {
    name: 'nocha-offline-assets',
    applyToEnvironment: (env) => env.name === 'client',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => /\.(js|css|woff2)$/.test(f))
        .sort()
        .map((f) => `/${f}`)
      let h = 0
      for (const c of files.join('\n')) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0
      this.emitFile({
        type: 'asset',
        fileName: 'offline-assets.json',
        source: JSON.stringify({ build: (h >>> 0).toString(36), files }),
      })
    },
  }
}

/** TanStack Start's own packages: they import the app (its router and routes). */
const START = /node_modules[\\/]@tanstack[\\/](react-start|start-)/

/** A module of one of these packages (a scope like '@codemirror' takes all of it). */
const lib = (...names: string[]) => {
  const re = new RegExp(`node_modules[\\\\/](${names.map((n) => n.replace(/[/.]/g, (c) => (c === '/' ? '[\\\\/]' : '\\.'))).join('|')})[\\\\/]`)
  return (id: string) => re.test(id) && !START.test(id)
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // This build's id, the same in the server and the page (src/lib/build.ts): a page left open across a
  // deploy hears the new one over /api/events and reloads (its server functions are gone).
  define: { __NOCHA_BUILD__: JSON.stringify(Date.now().toString(36)) },
  plugins: [
    tailwindcss(),
    nitro(),
    tanstackStart(),
    viteReact(),
    offlineAssets(),
  ],
  // Reminders and the outbox start with the server, not with the first page load.
  // Assets also built as .br and .gz, served to browsers that take them: the app's script goes from
  // 1.2 MB to about 0.3 MB, which a phone downloads on a cold start and after each deploy.
  // The scripts from node_modules in chunks of their own, by package family: their names (hashes) stay
  // the same while they don't change, so after a deploy the phone keeps them, compiled, and fetches
  // only the app's own code again (public/sw.js keeps files by name). Not TanStack Start's own
  // packages (@tanstack/react-start, start-*): they import the app itself, and a group takes in what
  // its modules import, so one with them in it would be the whole app again.
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: 'vendor-react', test: lib('react', 'react-dom', 'scheduler'), priority: 30 },
                { name: 'vendor-router', test: lib('@tanstack/router-core', '@tanstack/react-router', '@tanstack/history', '@tanstack/store', '@tanstack/react-store', 'seroval', 'seroval-plugins'), priority: 25 },
                { name: 'vendor-editor', test: lib('@codemirror', '@lezer', 'crelt', 'style-mod', 'w3c-keyname', '@marijn'), priority: 20 },
                { name: 'vendor', test: (id: string) => /node_modules[\\/]/.test(id) && !START.test(id), priority: 10 },
              ],
            },
          },
        },
      },
    },
  },
  nitro: { plugins: ['./src/server/plugins/background.ts'], compressPublicAssets: { gzip: true, brotli: true } },
})

export default config

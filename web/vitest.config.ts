// Tests only: no app plugins (Nitro, TanStack Start), just the `#/` import alias.
// Server tests run in Node; one that renders a component starts with `// @vitest-environment happy-dom` (tests/ui.tsx).
import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '#': path.resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
  },
})

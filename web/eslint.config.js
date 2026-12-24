// `npm run lint`. TypeScript's own checks (tsc, strict) catch types and unused names; this adds the
// React hook rules (hooks called in order, effects listing what they use) and ESLint's recommended set.
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['.output', '.nitro', '.tanstack', 'releases', 'current', 'node_modules', 'src/routeTree.gen.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // `try { ... } catch {}`: a best effort whose failure changes nothing (cleanup, a closed stream).
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // tsc's noUnusedLocals/noUnusedParameters already report these.
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    // Only src/server/ has the database: a server function (src/functions/) checks what it's given and
    // calls the module there that does the work (web/README.md).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/server/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/db.server'], message: 'Only src/server/ uses the database: put this in a module there and call it.' }] },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'public/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.serviceworker } },
  },
)

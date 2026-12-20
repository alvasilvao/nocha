// Claude's sign-in from the page (server/claude-login.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { cancelClaudeLogin, claudeStatus, sendClaudeCode, startClaudeLogin } from '#/server/claude-login.server'

export type { ClaudeStatus } from '#/server/claude-login.server'

export const getClaudeStatus = createServerFn({ method: 'GET' }).handler(() => claudeStatus())

export const beginClaudeLogin = createServerFn({ method: 'POST' }).handler(() => startClaudeLogin())

export const finishClaudeLogin = createServerFn({ method: 'POST' })
  .validator((code: string) => String(code).slice(0, 4000))
  .handler(({ data }) => sendClaudeCode(data))

export const stopClaudeLogin = createServerFn({ method: 'POST' }).handler(() => {
  cancelClaudeLogin()
  return { ok: true }
})

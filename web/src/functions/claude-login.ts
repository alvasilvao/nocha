// Claude's sign-in from the page (server/claude-login.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { claudeIsIn } from '#/server/setup.server'
import { cancelClaudeLogin, claudeStatus, sendClaudeCode, startClaudeLogin } from '#/server/claude-login.server'

export type { ClaudeStatus } from '#/server/claude-login.server'

export const getClaudeStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const s = await claudeStatus()
  if (s.loggedIn) claudeIsIn()
  return s
})

export const beginClaudeLogin = createServerFn({ method: 'POST' }).handler(() => startClaudeLogin())

export const finishClaudeLogin = createServerFn({ method: 'POST' })
  .validator((code: string) => String(code).slice(0, 4000))
  .handler(async ({ data }) => {
    const s = await sendClaudeCode(data)
    if (s.loggedIn) claudeIsIn()
    return s
  })

export const stopClaudeLogin = createServerFn({ method: 'POST' }).handler(() => {
  cancelClaudeLogin()
  return { ok: true }
})

// The AI's choice and sign-in from the page (server/claude-login.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { claudeIsIn } from '#/server/setup.server'
import {
  aiState,
  aiStatus,
  cancelClaudeLogin,
  chooseEngine,
  claudeStatus,
  sendClaudeCode,
  startClaudeLogin,
} from '#/server/claude-login.server'
import type { Engine } from '#/server/claude-login.server'
import { setSearchKey } from '#/server/voice-key.server'

export type { Ai, ClaudeStatus, Engine, Link, PiStatus } from '#/server/claude-login.server'

/** Whether the chosen AI is signed in (setup, New job). */
export const getAiStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const s = await aiStatus()
  if (s.loggedIn) claudeIsIn()
  return s
})

export const getAi = createServerFn({ method: 'GET' }).handler(() => aiState())

export const setAi = createServerFn({ method: 'POST' })
  .validator((c: Engine): Engine => ({ engine: c.engine === 'pi' ? 'pi' : 'claude', model: String(c.model).slice(0, 200) }))
  .handler(({ data }) => chooseEngine(data))

/** The web search key pasted in Settings → AI; '' removes it. */
export const saveSearchKey = createServerFn({ method: 'POST' })
  .validator((key: string) => String(key ?? '').slice(0, 600))
  .handler(({ data }) => setSearchKey(data))

export const getClaudeStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const s = await claudeStatus()
  if (s.loggedIn) claudeIsIn()
  return s
})

export const beginClaudeLogin = createServerFn({ method: 'POST' })
  .validator((provider: string | null) => (provider ? String(provider).slice(0, 40) : null))
  .handler(({ data }) => startClaudeLogin(data))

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

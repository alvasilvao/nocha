// The AI's choice and sign-in from the page (server/claude-login.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { claudeIsIn } from '#/server/setup.server'
import {
  aiState,
  aiStatus,
  cancelClaudeLogin,
  chooseEngine,
  claudeStatus,
  loginProgress,
  sendClaudeCode,
  signOut,
  startClaudeLogin,
} from '#/server/claude-login.server'
import type { Engine } from '#/server/claude-login.server'
import { modelReview, modelSuggestions, setModels } from '#/server/ai-models.server'
import type { ModelPick } from '#/server/ai-models.server'
import { localServer, removeLocalServer, setLocalServer } from '#/server/local-model.server'
import { setSearchKey } from '#/server/voice-key.server'

export type { ModelRow } from '#/server/ai-models.server'
export type { LocalServer } from '#/server/local-model.server'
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

/** The models chosen for agents and jobs that don't work with the AI in use. */
export const getModelReview = createServerFn({ method: 'GET' }).handler(() => modelReview())

/** What to use instead of each, by its key; the AI in use is asked. */
export const suggestModels = createServerFn({ method: 'POST' }).handler(() => modelSuggestions())

/** Sets the approved ones, and says what's left to choose. */
export const saveModels = createServerFn({ method: 'POST' })
  .validator((picks: ModelPick[]) => (Array.isArray(picks) ? picks : []).slice(0, 500).map((p) => ({ key: String(p?.key).slice(0, 100), model: String(p?.model ?? '').slice(0, 200) })))
  .handler(({ data }) => setModels(data))

/** The web search key pasted in Settings → AI; '' removes it. */
export const saveSearchKey = createServerFn({ method: 'POST' })
  .validator((key: string) => String(key ?? '').slice(0, 600))
  .handler(({ data }) => setSearchKey(data))

/** A server of your own, tried before it's saved. */
export const saveLocalServer = createServerFn({ method: 'POST' })
  .validator((d: { url: string; key: string; context: number }) => ({ url: String(d.url).slice(0, 500), key: String(d.key ?? '').slice(0, 600), context: Number(d.context) }))
  .handler(({ data }) => setLocalServer(data.url, data.key, data.context))

export const forgetLocalServer = createServerFn({ method: 'POST' }).handler(() => {
  removeLocalServer()
  return localServer()
})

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

/** Whether the sign-in going has worked yet, for one with nothing to paste back. */
export const getLoginProgress = createServerFn({ method: 'GET' })
  .validator((provider: string) => String(provider).slice(0, 40))
  .handler(({ data }) => {
    const p = loginProgress(data)
    if (p.ok) claudeIsIn()
    return p
  })

export const signOutOfAi = createServerFn({ method: 'POST' })
  .validator((provider: string | null) => (provider ? String(provider).slice(0, 40) : null))
  .handler(async ({ data }) => {
    await signOut(data)
    return { ok: true }
  })

export const stopClaudeLogin = createServerFn({ method: 'POST' }).handler(() => {
  cancelClaudeLogin()
  return { ok: true }
})

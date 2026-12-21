// The Agents page (server/agents.server.ts) and Settings → Housekeeping. Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { agentsPage, deleteAgent, editAgent, housekeeping, moveJob, newAgent, pauseJob, scheduleJob } from '#/server/agents.server'
import type { AgentFields } from '#/server/agents.server'

export type { AgentCard, AgentJob, Housekeeping } from '#/server/agents.server'

export const getAgents = createServerFn({ method: 'GET' }).handler(async () => {
  const page = await agentsPage().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }))
  return { page, now: Date.now() }
})

export const getHousekeeping = createServerFn({ method: 'GET' }).handler(async () => {
  const rows = await housekeeping().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }))
  return { rows, now: Date.now() }
})

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const id = (v: unknown, what: string) => {
  const s = String(v ?? '')
  if (!ID.test(s)) throw new Error(`Not ${what}: ${s}`)
  return s
}
const fields = (f: AgentFields): AgentFields => {
  const out: AgentFields = {}
  for (const k of ['label', 'icon', 'about', 'instructions'] as const) if (f?.[k] !== undefined) out[k] = String(f[k]).slice(0, 4000)
  return out
}

export const createAgent = createServerFn({ method: 'POST' })
  .validator((f: AgentFields) => fields(f))
  .handler(({ data }) => newAgent(data))

export const changeAgent = createServerFn({ method: 'POST' })
  .validator((x: { id: string; fields: AgentFields }) => ({ id: id(x?.id, 'an agent'), fields: fields(x?.fields ?? {}) }))
  .handler(({ data }) => editAgent(data.id, data.fields))

export const removeAgent = createServerFn({ method: 'POST' })
  .validator((x: string) => id(x, 'an agent'))
  .handler(({ data }) => deleteAgent(data))

export const moveJobTo = createServerFn({ method: 'POST' })
  .validator((x: { job: string; agent: string }) => ({ job: id(x?.job, 'a job'), agent: id(x?.agent, 'an agent') }))
  .handler(({ data }) => moveJob(data.job, data.agent))

export const setJobPaused = createServerFn({ method: 'POST' })
  .validator((x: { job: string; paused: boolean }) => ({ job: id(x?.job, 'a job'), paused: x?.paused === true }))
  .handler(({ data }) => pauseJob(data.job, data.paused))

export const setJobSchedule = createServerFn({ method: 'POST' })
  .validator((x: { job: string; times: string[] }) => ({
    job: id(x?.job, 'a job'),
    times: (Array.isArray(x?.times) ? x.times : []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 4),
  }))
  .handler(({ data }) => scheduleJob(data.job, data.times))

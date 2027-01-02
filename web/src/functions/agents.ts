// The Agents page (server/agents.server.ts) and Settings → Housekeeping. Bodies run on the server only.
import { MAX_TIMES } from '#/lib/schedule-words'
import { createServerFn } from '@tanstack/react-start'
import { agentsPage, deleteAgent, deleteJob, editAgent, editJob, housekeeping, moveJob, newAgent, pauseJob, permissions, scheduleJob } from '#/server/agents.server'
import { agentIntro } from '#/server/dm.server'
import type { AgentFields, JobFields } from '#/server/agents.server'

export type { AgentCard, AgentJob, Housekeeping } from '#/server/agents.server'

export type { AgentIntro } from '#/server/dm.server'

export const getAgents = createServerFn({ method: 'GET' }).handler(async () => {
  const page = await agentsPage().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }))
  return { page, now: Date.now() }
})

/** The Permissions page (routes/permissions.tsx). */
export const getPermissions = createServerFn({ method: 'GET' }).handler(() =>
  permissions().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
)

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
  for (const k of ['label', 'icon', 'about', 'soul', 'model'] as const) if (f?.[k] !== undefined) out[k] = String(f[k]).slice(0, 6000)
  return out
}

/** Who an agent is, for the top of its DM (components/AgentIntro.tsx). */
export const getAgentIntro = createServerFn({ method: 'GET' })
  .validator((x: string) => id(x, 'an agent'))
  .handler(({ data }) => agentIntro(data))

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
  .validator((x: { job: string; times: string[]; timezone?: string }) => ({
    job: id(x?.job, 'a job'),
    times: (Array.isArray(x?.times) ? x.times : []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, MAX_TIMES),
    timezone: x?.timezone === undefined ? undefined : String(x.timezone).trim().replace(/^-+/, '').slice(0, 100),
  }))
  .handler(({ data }) => scheduleJob(data.job, data.times, data.timezone))

export const changeJob = createServerFn({ method: 'POST' })
  .validator((x: { job: string; fields: JobFields }) => {
    const out: JobFields = {}
    for (const k of ['label', 'icon', 'instructions', 'prompt', 'model'] as const) if (x?.fields?.[k] !== undefined) out[k] = String(x.fields[k]).slice(0, 30_000)
    return { job: id(x?.job, 'a job'), fields: out }
  })
  .handler(({ data }) => editJob(data.job, data.fields))

export const removeJob = createServerFn({ method: 'POST' })
  .validator((x: string) => id(x, 'a job'))
  .handler(({ data }) => deleteJob(data))

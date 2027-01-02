// New job (server/new-job.server.ts). Bodies run on the server only.
import { MAX_TIMES } from '#/lib/schedule-words'
import { createServerFn } from '@tanstack/react-start'
import { galleryIdeas, jobNeeds, jobTemplates, makeCustomJob, makeJob } from '#/server/new-job.server'
import { settleNotesHistory } from '#/server/welcome.server'
import type { CustomSpec, JobSpec } from '#/server/new-job.server'
import { listAgentInfo } from '#/server/agents.server'

export type { Access, CustomSpec, JobSpec, JobTemplate } from '#/server/new-job.server'

/** New job's page: the templates, the gallery's ideas, and what each agent can reach, which a job of my own can do. */
export const getNewJobPage = createServerFn({ method: 'GET' }).handler(async () => {
  const [templates, ideas, agents] = await Promise.all([
    jobTemplates(),
    galleryIdeas().catch(() => []),
    listAgentInfo().then((l) => l.agents.map(({ id, label, limitsAccess }) => ({ id, label, access: limitsAccess })), () => []),
  ])
  return { templates, ideas, agents }
})

/** A job of my own: it can do what its agent can. */
export const createCustomJob = createServerFn({ method: 'POST' })
  .validator((j: CustomSpec) => ({
    label: String(j?.label ?? ''),
    icon: String(j?.icon ?? ''),
    schedule: Array.isArray(j?.schedule) ? j.schedule.map(String).slice(0, MAX_TIMES) : [],
    timezone: j?.timezone ? String(j.timezone).slice(0, 100) : undefined,
    prompt: String(j?.prompt ?? '').slice(0, 8000),
    instructions: String(j?.instructions ?? '').slice(0, 4000),
    agent: j?.agent ? String(j.agent) : undefined,
  }))
  .handler(async ({ data }) => {
    await settleNotesHistory()
    return makeCustomJob(data)
  })

export const createNewJob = createServerFn({ method: 'POST' })
  .validator((j: JobSpec) => ({
    template: String(j.template ?? ''),
    label: String(j.label ?? ''),
    icon: String(j.icon ?? ''),
    schedule: Array.isArray(j.schedule) ? j.schedule.map(String).slice(0, MAX_TIMES) : [],
    timezone: j?.timezone ? String(j.timezone).slice(0, 100) : undefined,
    instructions: String(j.instructions ?? ''),
    web: j.web !== false,
    agent: j.agent ? String(j.agent) : undefined,
    widen: j.widen === true,
  }))
  .handler(async ({ data }) => {
    await settleNotesHistory()
    return makeJob(data)
  })

/** What a job from this template needs past its agent's limits ([] if it fits). */
export const newJobNeeds = createServerFn({ method: 'POST' })
  .validator((x: { template: string; web: boolean; agent?: string }) => ({
    template: String(x?.template ?? ''),
    web: x?.web !== false,
    agent: x?.agent ? String(x.agent) : undefined,
  }))
  .handler(({ data }) => jobNeeds(data.template, data.web, data.agent))

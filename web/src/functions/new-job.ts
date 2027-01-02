// New job (server/new-job.server.ts). Bodies run on the server only.
import { MAX_TIMES } from '#/lib/schedule-words'
import { createServerFn } from '@tanstack/react-start'
import { customNeeds, galleryIdeas, jobNeeds, jobTemplates, makeCustomJob, makeJob } from '#/server/new-job.server'
import { settleNotesHistory } from '#/server/welcome.server'
import type { CustomSpec, JobSpec } from '#/server/new-job.server'
import { limitsOf } from '#/functions/agents'

export type { Access, CustomSpec, JobSpec, JobTemplate } from '#/server/new-job.server'

/** New job's page: the templates and the gallery's ideas. */
export const getNewJobPage = createServerFn({ method: 'GET' }).handler(async () => {
  const [templates, ideas] = await Promise.all([jobTemplates(), galleryIdeas().catch(() => [])])
  return { templates, ideas }
})

/** A job of my own: what it needs past its agent's limits, then making it. */
export const customJobNeeds = createServerFn({ method: 'POST' })
  .validator((x: { rules: CustomSpec['rules']; agent?: string }) => ({ rules: limitsOf(x?.rules), agent: x?.agent ? String(x.agent) : undefined }))
  .handler(({ data }) => customNeeds(data.rules, data.agent))

export const createCustomJob = createServerFn({ method: 'POST' })
  .validator((j: CustomSpec) => ({
    label: String(j?.label ?? ''),
    icon: String(j?.icon ?? ''),
    schedule: Array.isArray(j?.schedule) ? j.schedule.map(String).slice(0, MAX_TIMES) : [],
    timezone: j?.timezone ? String(j.timezone).slice(0, 100) : undefined,
    prompt: String(j?.prompt ?? '').slice(0, 8000),
    instructions: String(j?.instructions ?? '').slice(0, 4000),
    rules: limitsOf(j?.rules),
    agent: j?.agent ? String(j.agent) : undefined,
    widen: j?.widen === true,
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

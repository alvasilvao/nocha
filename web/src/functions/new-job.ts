// New job (server/new-job.server.ts). Bodies run on the server only.
import { MAX_TIMES } from '#/lib/schedule-words'
import { createServerFn } from '@tanstack/react-start'
import { galleryIdeas, jobTemplates, makeCustomJob, makeJob } from '#/server/new-job.server'
import { settleNotesHistory } from '#/server/welcome.server'
import type { CustomSpec, JobSpec } from '#/server/new-job.server'

export type { CustomSpec, JobSpec, JobTemplate } from '#/server/new-job.server'

/** New job's page: the templates and the gallery's ideas. */
export const getNewJobPage = createServerFn({ method: 'GET' }).handler(async () => {
  const [templates, ideas] = await Promise.all([
    jobTemplates(),
    galleryIdeas().catch(() => []),
  ])
  return { templates, ideas }
})

/** A job of my own. */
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
    agent: j.agent ? String(j.agent) : undefined,
  }))
  .handler(async ({ data }) => {
    await settleNotesHistory()
    return makeJob(data)
  })

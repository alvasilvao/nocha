// New job (server/new-job.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { draftJob, galleryIdeas, jobTemplates, makeJob } from '#/server/new-job.server'
import type { JobSpec } from '#/server/new-job.server'

export type { Access, Draft, JobSpec, JobTemplate } from '#/server/new-job.server'

export const getJobTemplates = createServerFn({ method: 'GET' }).handler(() => jobTemplates())

/** New job's page: the templates and the gallery's ideas. */
export const getNewJobPage = createServerFn({ method: 'GET' }).handler(async () => {
  const [templates, ideas] = await Promise.all([jobTemplates(), galleryIdeas().catch(() => [])])
  return { templates, ideas }
})

export const draftNewJob = createServerFn({ method: 'POST' })
  .validator((text: string) => String(text ?? '').slice(0, 2000))
  .handler(({ data }) => draftJob(data))

export const createNewJob = createServerFn({ method: 'POST' })
  .validator((j: JobSpec) => ({
    template: String(j.template ?? ''),
    label: String(j.label ?? ''),
    icon: String(j.icon ?? ''),
    schedule: Array.isArray(j.schedule) ? j.schedule.map(String).slice(0, 4) : [],
    instructions: String(j.instructions ?? ''),
    web: j.web !== false,
    agent: j.agent ? String(j.agent) : undefined,
  }))
  .handler(({ data }) => makeJob(data))

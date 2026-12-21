// The Welcome flow (server/welcome.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { listRuns } from '#/server/runs.server'
import { addIdea, chooseNotesHistory, createJob, dismissWelcome, markWelcomeOpened, runFirst, setupState, welcomeNeeded } from '#/server/welcome.server'
import type { NewJob } from '#/server/welcome.server'
import { hideSetup } from '#/server/setup.server'

export type { NotesHistory, SetupState, Template } from '#/server/welcome.server'
export type { SetupStep } from '#/server/setup.server'
export type { Idea } from '#/server/new-job.server'

export const getSetupState = createServerFn({ method: 'GET' }).handler(() => setupState())

export const needsWelcome = createServerFn({ method: 'GET' }).handler(() => welcomeNeeded())

export const openedWelcome = createServerFn({ method: 'POST' }).handler(() => {
  markWelcomeOpened()
  return { ok: true }
})

export const finishWelcome = createServerFn({ method: 'POST' }).handler(() => {
  dismissWelcome()
  return { ok: true }
})

/** Puts away the home list's Finish setting up. */
export const hideSetupList = createServerFn({ method: 'POST' }).handler(() => {
  hideSetup()
  return { ok: true }
})

/** Keep a history of the vault (Nocha commits its changes), or not. */
export const setNotesHistory = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => chooseNotesHistory(data))

export const makeFirstJob = createServerFn({ method: 'POST' })
  .validator((j: NewJob) => ({
    template: String(j.template),
    label: String(j.label ?? ''),
    at: String(j.at ?? ''),
    instructions: String(j.instructions ?? ''),
  }))
  .handler(({ data }) => createJob(data))

/** A gallery idea, made someone's with their answer (Welcome's Add). */
export const addGalleryIdea = createServerFn({ method: 'POST' })
  .validator((d: { id: string; answer: string; agent?: string }) => ({
    id: String(d.id),
    answer: String(d.answer ?? ''),
    agent: d.agent ? String(d.agent) : undefined,
  }))
  .handler(({ data }) => addIdea(data.id, data.answer, data.agent))

export const startFirstRun = createServerFn({ method: 'POST' })
  .validator((name: string) => String(name))
  .handler(({ data }) => runFirst(data))

/** A job's run as it goes: its state and last log lines (Welcome watches its first run). */
export const getRunProgress = createServerFn({ method: 'GET' })
  .validator((name: string) => String(name))
  .handler(async ({ data }) => {
    const row = (await listRuns([data], { log: true }))[0]
    return row ? { result: row.result, last: row.last, log: row.log ?? [] } : { result: 'never' as const, last: null, log: [] }
  })

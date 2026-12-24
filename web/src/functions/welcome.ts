// Setting up a new install (server/welcome.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { listRuns } from '#/server/runs.server'
import { START_HERE_ID, addIdea, chooseNotesHistory, ensureStartHere, markWelcomeOpened, runFirst, setupState, welcomeNeeded } from '#/server/welcome.server'

export type { NotesHistory, SetupState, Template } from '#/server/welcome.server'
export type { SetupStep } from '#/server/setup.server'
export type { Idea } from '#/server/new-job.server'

export const getSetupState = createServerFn({ method: 'GET' }).handler(() => setupState())

/** The Start here note's id, while it's in the vault. */
export const getStartHere = createServerFn({ method: 'GET' }).handler(() => (ensureStartHere(false) ? START_HERE_ID : null))

export const needsWelcome = createServerFn({ method: 'GET' }).handler(() => welcomeNeeded())

export const openedWelcome = createServerFn({ method: 'POST' }).handler(() => {
  markWelcomeOpened()
  return { ok: true }
})

/** Keep a history of the vault (Nocha commits its changes), or not. */
export const setNotesHistory = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => chooseNotesHistory(data))

/** A gallery idea, made someone's with their answer (New job's Add). */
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

/** A job's run as it goes: its state and last log lines (New job watches its first run). */
export const getRunProgress = createServerFn({ method: 'GET' })
  .validator((name: string) => String(name))
  .handler(async ({ data }) => {
    const row = (await listRuns([data], { log: true }))[0]
    return row ? { result: row.result, last: row.last, log: row.log ?? [] } : { result: 'never' as const, last: null, log: [] }
  })

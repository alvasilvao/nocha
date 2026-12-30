// Setting up a new install (server/welcome.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { canManage } from '#/server/management.server'
import { listRuns } from '#/server/runs.server'
import { isWantStep } from '#/lib/look-around'
import type { WantStep } from '#/lib/look-around'
import { gettingStarted, writeGettingStarted } from '#/server/getting-started.server'
import { didLook, skipWant } from '#/server/look-around.server'
import { addIdea, chooseNotesHistory, markWelcomeOpened, runFirst, setupState, welcomeNeeded } from '#/server/welcome.server'

export type { NotesHistory, SetupState, Template } from '#/server/welcome.server'
export type { Setup, SetupStep } from '#/server/setup.server'
export type { Idea } from '#/server/new-job.server'

export const getSetupState = createServerFn({ method: 'GET' }).handler(async () => ({ ...await setupState(), manage: canManage(getRequest()) }))

/** The Getting started channel's name, while it's there. */
export const getGettingStarted = createServerFn({ method: 'GET' }).handler(() => gettingStarted()?.name ?? null)

/** Writes the Getting started channel if it isn't there (Help's button). Its name. */
export const openGettingStarted = createServerFn({ method: 'POST' }).handler(() => writeGettingStarted().name)

/** All notes opened, a note found in it, or a shortcut used: parts of Look around that only the page sees. */
export const didExplore = createServerFn({ method: 'POST' })
  .validator((part: 'open' | 'find' | 'jump' | 'letters') => {
    if (!['open', 'find', 'jump', 'letters'].includes(part)) throw new Error('Not a part')
    return part
  })
  .handler(({ data }) => didLook(data))

/** Skips steps of When you want, or (Undo) takes that back. */
export const skipWantSteps = createServerFn({ method: 'POST' })
  .validator((d: { steps: WantStep[]; skip: boolean }) => {
    if (!Array.isArray(d.steps) || !d.steps.every(isWantStep)) throw new Error('Not a step')
    return { steps: d.steps, skip: Boolean(d.skip) }
  })
  .handler(({ data }) => skipWant(data.steps, data.skip))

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

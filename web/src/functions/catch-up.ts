// Catch up and New in notes (server/catch-up.server.ts, server/notes-new.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { catchUp } from '#/server/catch-up.server'
import type { CatchUpCard } from '#/server/catch-up.server'
import { newRuns } from '#/server/notes-new.server'
import type { NewRun } from '#/server/notes-new.server'

export type { CatchUpCard, CatchUpChannel } from '#/server/catch-up.server'
export type { NewRun } from '#/server/notes-new.server'

/**
 * Every channel with unread posts or due reminders, most recently updated first, with (the first
 * 50 of) those posts and the reminders. New thread answers aren't here: they're on the Threads page;
 * nor notes others changed: they're on New in notes (getNotesNews).
 */
export const getCatchUp = createServerFn({ method: 'GET' }).handler(async (): Promise<CatchUpCard[]> => catchUp())

/** New in notes: a card per run that changed notes I haven't seen since (server/notes-new.server.ts). */
export const getNotesNews = createServerFn({ method: 'GET' }).handler(async (): Promise<NewRun[]> => newRuns())

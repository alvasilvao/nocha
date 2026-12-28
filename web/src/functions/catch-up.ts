// Catch up and New in notes (server/catch-up.server.ts, server/notes-new.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { catchUp, catchUpPosts } from '#/server/catch-up.server'
import type { CatchUpCard } from '#/server/catch-up.server'
import { listedRuns, newRuns } from '#/server/notes-new.server'
import type { NewRun } from '#/server/notes-new.server'
import { ymd } from '#/lib/dates'

export type { CatchUpCard, CatchUpChannel, CatchUpPost } from '#/server/catch-up.server'
export type { ListedNote, ListedRun, NewRun } from '#/server/notes-new.server'

/**
 * Every channel with unread posts, most recently updated first, with (the first 50 of) those posts.
 * New thread answers aren't here: they're on Threads & DMs; nor notes others changed: they're on New
 * in notes (getNotesNews).
 */
export const getCatchUp = createServerFn({ method: 'GET' }).handler(async (): Promise<CatchUpCard[]> => catchUp())

/** Catch up's list: posts new and read, newest first. */
export const getCatchUpPosts = createServerFn({ method: 'GET' }).handler(async () => ({ items: catchUpPosts(), today: ymd(new Date()) }))

/** New in notes: a card per run that changed notes I haven't seen since (server/notes-new.server.ts). */
export const getNotesNews = createServerFn({ method: 'GET' }).handler(async (): Promise<NewRun[]> => newRuns())

/** New in notes' list: runs seen and not, newest first. */
export const getNotesNewsList = createServerFn({ method: 'GET' }).handler(async () => ({ items: await listedRuns(), today: ymd(new Date()) }))

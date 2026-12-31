// The side panel, and its order: Starred and Channels (server/sidebar.server.ts, server/stars.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { jobAuthorDms } from '#/server/agents.server'
import { notify } from '#/server/bus.server'
import { didLook } from '#/server/look-around.server'
import { folderAt, noteLines } from '#/server/note-view.server'
import { recentNotes, recentPage } from '#/server/recent-notes.server'
import { sidebar } from '#/server/sidebar.server'
import { ymd } from '#/lib/dates'
import { STAR_KINDS, orderChannels as orderChannelRows, orderStars as orderStarRows, setStar, stars } from '#/server/stars.server'
import type { Star } from '#/server/stars.server'

export type { RecentItem, RecentNotes } from '#/server/recent-notes.server'
export type { Star, StarKind } from '#/server/stars.server'

export const getSidebar = createServerFn({ method: 'GET' }).handler(async () => ({ ...sidebar(getRequest()), jobDms: jobAuthorDms(), recent: await recentNotes() }))

/** A folder's page filtered (components/RecentRows.tsx): the notes I opened last, or those others changed last, anywhere in the folder at the address `in` ('' is the top). Null if there's no such folder. */
export const getRecent = createServerFn({ method: 'GET' })
  .validator((d: { list?: string; in?: string }) => ({ list: d?.list === 'updated' ? ('updated' as const) : ('opened' as const), in: String(d?.in ?? '').slice(0, 1000) }))
  .handler(async ({ data }) => {
    const folder = folderAt(data.in)
    return folder === null ? null : { items: await recentPage(data.list, folder), today: ymd(new Date()) }
  })

/** The Starred page: what its notes' rows say. Which ones, and their order, come with the root. */
export const getStarredLines = createServerFn({ method: 'GET' }).handler(async () => noteLines(stars().flatMap((s) => (s.kind === 'note' ? [s.ref] : []))))

const checkStar = (d: Star): Star => {
  if (!STAR_KINDS.includes(d?.kind)) throw new Error('Unknown kind')
  const ref = String(d.ref ?? '')
  if (!ref) throw new Error('Nothing to star')
  return { kind: d.kind, ref }
}

/** Stars a channel, folder or note (it goes to the end of Starred), or unstars it. */
export const setStarred = createServerFn({ method: 'POST' })
  .validator((d: Star & { on: boolean }) => ({ ...checkStar(d), on: Boolean(d.on) }))
  .handler(async ({ data: { on, ...star } }) => {
    setStar(star, on)
    if (on && star.kind === 'note') didLook('star')
    notify('sidebar')
    return { ok: true }
  })

/** Starred in the order dragged. */
export const orderStars = createServerFn({ method: 'POST' })
  .validator((d: Star[]) => {
    if (!Array.isArray(d)) throw new Error('Expected a list')
    return d.map(checkStar)
  })
  .handler(async ({ data }) => {
    orderStarRows(data)
    notify('sidebar')
    return { ok: true }
  })

/** Channels in the order dragged (ids); one id alone moves that channel to the top. */
export const orderChannels = createServerFn({ method: 'POST' })
  .validator((d: string[]) => {
    if (!Array.isArray(d)) throw new Error('Expected a list')
    return d.map(String)
  })
  .handler(async ({ data }) => {
    orderChannelRows(data)
    notify('sidebar')
    return { ok: true }
  })

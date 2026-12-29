// A channel's page, its read state and its menu (server/channels.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { channelPage, markChannelRead, markEverythingRead, markPostRead, markPostsRead, moveCursor, setFlag } from '#/server/channels.server'
import type { ChannelPage } from '#/server/channels.server'
import { agentOfDm } from '#/lib/dm'
import { nextRunOf } from '#/server/channel-about.server'
import { lastIntro } from '#/server/dm.server'
import { replyTo } from '#/server/thread-view.server'
import { lateCutoff } from '#/server/late.server'
import { keyFrom, once } from '#/server/once.server'
import { undoReads, undoable } from '#/server/undo-reads.server'

export type { ChannelPage, ChannelSummary } from '#/server/channels.server'

/**
 * A channel by its name (its URL: /channels/football), with its messages (channelMessages: the latest, or
 * from an older one linked to). Given the channel's id instead (an old URL), it
 * returns only `redirectTo`, the name to go to.
 */
export const getChannel = createServerFn({ method: 'GET' })
  .validator((d: { name: string; from?: number }) => ({ name: String(d.name), from: d.from ? Number(d.from) : undefined }))
  .handler(async ({ data: { name, from } }): Promise<ChannelPage | { redirectTo: string } | null> => {
    const page = channelPage(name, from)
    if (!page || 'redirectTo' in page) return page
    // What else is on it, so none of it arrives after the page.
    const { id } = page.channel
    const nextRun = nextRunOf(id)
    const agent = agentOfDm(id)
    if (agent !== null) return { ...page, nextRun, intro: await lastIntro(agent) }
    const last = id === 'daily' ? undefined : page.messages.at(-1) // the Journal has no reply box
    return { ...page, nextRun, reply: last && replyTo(last.id) }
  })

/**
 * Moves a channel's read cursor: everything up to and including lastReadId counts as read. Only
 * forward (read further elsewhere since, or a Catch up card with only reminders: 0), unless back
 * (Mark unread from here). undoKey: kept, so undoMarkedRead can put it back (Catch up).
 */
export const setReadCursor = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; lastReadId: number; back?: boolean; undoKey?: string }) => {
    const lastReadId = Number(d.lastReadId)
    if (!Number.isSafeInteger(lastReadId) || lastReadId < 0) throw new Error('lastReadId must be a message id')
    return { channelId: String(d.channelId), lastReadId, back: d.back === true, undoKey: keyFrom(d.undoKey) }
  })
  .handler(async ({ data }) => {
    undoable(data.undoKey, () => moveCursor(data.channelId, data.lastReadId, data.back))
    return { ok: true }
  })

/** One post read, or unread again, whatever the others in its channel are (Catch up's list). */
export const setPostRead = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; read: boolean }) => {
    const postId = Number(d.postId)
    if (!Number.isSafeInteger(postId) || postId <= 0) throw new Error('postId must be a message id')
    return { postId, read: Boolean(d.read) }
  })
  .handler(async ({ data }) => {
    markPostRead(data.postId, data.read)
    return { ok: true }
  })

/**
 * Everything read: channels, threads, reminders and New in notes. With notes: false, only posts
 * (Catch up's), or with home: true too all that Home counts (not New in notes). `at`: when it was asked for (the outbox's time): sent late, what came since
 * stays unread (server/late.server.ts). undoKey: as setReadCursor's (not for New in notes).
 */
export const markAllRead = createServerFn({ method: 'POST' })
  .validator((d: { notes?: boolean; home?: boolean; at?: number; undoKey?: string } | undefined) => ({
    notes: d?.notes !== false,
    home: d?.home === true,
    before: lateCutoff(d?.at),
    undoKey: keyFrom(d?.undoKey),
  }))
  .handler(async ({ data: { notes, home, before, undoKey } }) => {
    undoable(undoKey, () => (notes || home ? markEverythingRead(notes, before) : markPostsRead(before)))
    return { ok: true }
  })

/** Undo in Catch up and New in notes: what was marked with this undoKey, as it was (server/undo-reads.server.ts). */
export const undoMarkedRead = createServerFn({ method: 'POST' })
  .validator((d: { undoKey: string; key?: string }) => ({ undoKey: keyFrom(d.undoKey), key: keyFrom(d.key) }))
  .handler(async ({ data: { undoKey, key } }) => once(key, () => ({ ok: !!undoKey && undoReads(undoKey) })))

/**
 * Everything in the channel read (read: true), or its latest message unread again (read: false).
 * `at`: when it was asked for: sent late (server/late.server.ts), what came since stays unread.
 */
export const markChannel = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; read: boolean; at?: number }) => ({
    channelId: String(d.channelId),
    read: Boolean(d.read),
    before: lateCutoff(d.at),
  }))
  .handler(async ({ data }) => {
    markChannelRead(data.channelId, data.read, data.before)
    return { ok: true }
  })

/**
 * Mutes a channel (left out of unread totals and Catch up), or turns its push
 * notifications (🔔) on or off.
 */
export const setChannelFlag = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; flag: 'muted' | 'push'; on: boolean }) => {
    if (d.flag !== 'muted' && d.flag !== 'push') throw new Error('Unknown flag')
    return { channelId: String(d.channelId), flag: d.flag, on: Boolean(d.on) }
  })
  .handler(async ({ data }) => {
    setFlag(data.channelId, data.flag, data.on)
    return { ok: true }
  })

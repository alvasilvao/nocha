// A channel's page, its read state and its menu (server/channels.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { channelPage, markChannelRead, markEverythingRead, moveCursor, setFlag } from '#/server/channels.server'
import type { ChannelPage } from '#/server/channels.server'
import { lateCutoff } from '#/server/late.server'

export type { ChannelPage, ChannelSummary } from '#/server/channels.server'

/**
 * A channel by its name (its URL: /channels/football), with its messages (channelMessages: the latest, or
 * from an older one linked to). Given the channel's id instead (an old URL), it
 * returns only `redirectTo`, the name to go to.
 */
export const getChannel = createServerFn({ method: 'GET' })
  .validator((d: { name: string; from?: number }) => ({ name: String(d.name), from: d.from ? Number(d.from) : undefined }))
  .handler(async ({ data: { name, from } }): Promise<ChannelPage | { redirectTo: string } | null> => channelPage(name, from))

/**
 * Moves a channel's read cursor: everything up to and including lastReadId counts as read. Only
 * forward (read further elsewhere since, or a Catch up card with only reminders: 0), unless back
 * (Mark unread from here).
 */
export const setReadCursor = createServerFn({ method: 'POST' })
  .validator((d: { channelId: string; lastReadId: number; back?: boolean }) => {
    const lastReadId = Number(d.lastReadId)
    if (!Number.isSafeInteger(lastReadId) || lastReadId < 0) throw new Error('lastReadId must be a message id')
    return { channelId: String(d.channelId), lastReadId, back: d.back === true }
  })
  .handler(async ({ data }) => {
    moveCursor(data.channelId, data.lastReadId, data.back)
    return { ok: true }
  })

/**
 * Everything read: channels, threads, reminders, notifications, and (unless notes: false, Catch
 * up's) New in notes. `at`: when it was asked for (the outbox's time): sent late, what came since
 * stays unread (server/late.server.ts).
 */
export const markAllRead = createServerFn({ method: 'POST' })
  .validator((d: { notes?: boolean; at?: number } | undefined) => ({ notes: d?.notes !== false, before: lateCutoff(d?.at) }))
  .handler(async ({ data: { notes, before } }) => {
    markEverythingRead(notes, before)
    return { ok: true }
  })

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

// Messages: finding them, and their menu (hide, react, remind me).
import { createServerFn } from '@tanstack/react-start'
import { notify } from '#/server/bus.server'
import { lateCutoff } from '#/server/late.server'
import { setPreviewHidden } from '#/server/link-previews.server'
import { hideMessage, whereIs } from '#/server/message-actions.server'
import { didLook } from '#/server/look-around.server'
import { setReaction as setReactionRow } from '#/server/reactions.server'
import { clearDueReminders, setReminder as setReminderRow } from '#/server/reminders.server'
import { keyFrom } from '#/server/once.server'
import { undoable } from '#/server/undo-reads.server'
import { searchPosts } from '#/server/search.server'

export type { LinkPreview } from '#/server/link-previews.server'
export type { Message } from '#/server/message-view.server'
export type { SearchHit } from '#/server/search.server'

/** Where a message is now (/messages/<id> links): its channel, and its id after any newer version replaced it. */
export const findMessage = createServerFn({ method: 'GET' })
  .validator((id: number) => Number(id))
  .handler(async ({ data }) => whereIs(data))

/** Hides a message (hidden: true) or brings it back. */
export const setMessageHidden = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; hidden: boolean }) => ({ messageId: Number(d.messageId), hidden: Boolean(d.hidden) }))
  .handler(async ({ data }) => {
    hideMessage(data.messageId, data.hidden)
    return { ok: true }
  })

/** Messages for Search: words and filters (server/search.server.ts). */
export const searchMessages = createServerFn({ method: 'GET' })
  .validator((q: string) => String(q ?? '').slice(0, 200))
  .handler(async ({ data: q }) => searchPosts(q))

/** My reaction on a message: added (on), taken away, or toggled (on left out). */
export const setReaction = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; emoji: string; on?: boolean }) => ({
    messageId: Number(d.messageId),
    emoji: String(d.emoji),
    on: d.on === undefined ? undefined : Boolean(d.on),
  }))
  .handler(async ({ data }) => {
    const r = setReactionRow(data.messageId, data.emoji, data.on)
    if (r.on) didLook('react')
    notify(r.channelId)
    return { on: r.on }
  })

/** A link's card, taken off a message with its ✕ (or put back, Undo). */
export const hidePreview = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; url: string; hidden: boolean }) => ({
    messageId: Number(d.messageId),
    url: String(d.url),
    hidden: Boolean(d.hidden),
  }))
  .handler(async ({ data }) => setPreviewHidden(data.messageId, data.url, data.hidden))

/** "Remind me": the post comes back at dueAt (ms), or never (null). */
export const setReminder = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; dueAt: number | null }) => ({
    messageId: Number(d.messageId),
    dueAt: d.dueAt === null ? null : Number(d.dueAt),
  }))
  .handler(async ({ data }) => {
    setReminderRow(data.messageId, data.dueAt)
    return { ok: true }
  })

/** A channel's due reminders seen: those `ids` (the posts the page showed), or all (an older page's). */
export const clearReminders = createServerFn({ method: 'POST' })
  .validator((d: string | { channelId: string; at?: number; ids?: number[]; undoKey?: string }) =>
    typeof d === 'string'
      ? { channelId: d, before: undefined, ids: undefined, undoKey: undefined }
      : {
          channelId: String(d.channelId),
          before: lateCutoff(d.at),
          ids: Array.isArray(d.ids) ? d.ids.map(Number).filter(Number.isSafeInteger).slice(0, 500) : undefined,
          undoKey: keyFrom(d.undoKey),
        },
  )
  .handler(async ({ data }) => {
    undoable(data.undoKey, () => {
      if (clearDueReminders(data.channelId, data.before, data.ids)) notify(data.channelId)
    })
    return { ok: true }
  })

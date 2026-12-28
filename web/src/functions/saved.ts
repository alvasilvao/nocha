// Read later (server/later.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { keepText, removeLink, saveLink, saveMessageLink, savedLists, setArchived, setDone, setSavedReminder as setSavedReminderRow } from '#/server/later.server'
import { syncLaterTags } from '#/server/later-tags.server'
import { readLaterNotifications } from '#/server/notifications.server'

export type { SavedItem } from '#/server/later.server'

/** Saves a link from a message to Read later (on: true) or takes it off. Only links that are in the message. */
export const setReadLater = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; url: string; on: boolean }) => ({
    messageId: Number(d.messageId),
    url: String(d.url),
    on: Boolean(d.on),
  }))
  .handler(async ({ data }) => {
    saveMessageLink(data.messageId, data.url, data.on)
    return { ok: true }
  })

/** A link shared from another app (routes/share.tsx), or typed on the page (routes/later.tsx), on Read later. */
export const saveSharedLink = createServerFn({ method: 'POST' })
  .validator((d: { url: string; title: string }) => ({ url: String(d.url), title: String(d.title).trim() }))
  .handler(async ({ data }) => ({ id: saveLink(data.url, data.title) }))

/** Takes a link off Read later, wherever it was saved from. */
export const removeSavedLink = createServerFn({ method: 'POST' })
  .validator((d: { url: string }) => ({ url: String(d.url) }))
  .handler(async ({ data }) => {
    removeLink(data.url)
    return { ok: true }
  })

/** Marks a link read (done: true), or puts it back (done: false). */
export const setSavedDone = createServerFn({ method: 'POST' })
  .validator((d: { id: number; done: boolean }) => ({ id: Number(d.id), done: Boolean(d.done) }))
  .handler(async ({ data }) => {
    setDone(data.id, data.done)
    return { ok: true }
  })

/** Read later is on screen: its reminders' notifications are read. A POST the page sends once it
 *  shows, not part of loading it: a link from another site opening /later doesn't count. */
export const readLaterSeen = createServerFn({ method: 'POST' }).handler(async () => {
  readLaterNotifications()
  return { ok: true }
})

/**
 * Read later: everything to read (one whose reminder came due on top, then newest first), the
 * archived (most recently put away first) and the 50 most recently read.
 */
export const getSaved = createServerFn({ method: 'GET' })
  .validator((_kind: 'read') => 'read' as const)
  .handler(async () => {
    // One just tagged #later in the Journal is there.
    syncLaterTags(Date.now(), 2000)
    return savedLists()
  })

/** Fetches a saved link's text into the notes (one saved before that was done, or whose fetch failed). */
export const keepSavedText = createServerFn({ method: 'POST' })
  .validator((d: { id: number }) => ({ id: Number(d.id) }))
  .handler(async ({ data }) => keepText(data.id))

/** Archives a saved link (on) or puts it back to read. */
export const setSavedArchived = createServerFn({ method: 'POST' })
  .validator((d: { id: number; on: boolean }) => ({ id: Number(d.id), on: Boolean(d.on) }))
  .handler(async ({ data }) => {
    setArchived(data.id, data.on)
    return { ok: true }
  })

/** A saved link's reminder: at that time (ms) it comes back on top, with a push; null clears it. */
export const setSavedReminder = createServerFn({ method: 'POST' })
  .validator((d: { id: number; at: number | null }) => ({ id: Number(d.id), at: d.at === null ? null : Number(d.at) }))
  .handler(async ({ data }) => {
    setSavedReminderRow(data.id, data.at)
    return { ok: true }
  })

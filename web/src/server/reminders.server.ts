// Reminders ("Remind me" on a post): the post comes back at due_at, with a push, and counts as
// unread in its channel (sidebar, Catch up) until I see it: opening the channel, or Mark read in
// Catch up or on the channel. One per post; they move to a new version of it (postMessage).
// A note has one too: its push, notification and calendar entry, done once I open the note.
// Server only.
import fs from 'node:fs'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { fileOf } from './notes-index.server'
import { postTarget, readNotificationsAbout } from './notifications.server'
import { pushNoteReminder, pushReminder } from './push.server'
import { fireTodoAlerts } from './todo-alerts.server'
import { fireSavedReminders } from './later.server'
import { watchUpdates } from './update.server'
import { tidyIdle } from './tidy-todos.server'

/** How far ahead a reminder can be set. */
const MAX_AHEAD_MS = 366 * 86_400_000
/** How often due reminders are looked for. */
const CHECK_MS = 30_000

function checkDue(dueAt: number) {
  if (!Number.isSafeInteger(dueAt) || dueAt < Date.now() - 60_000 || dueAt > Date.now() + MAX_AHEAD_MS)
    throw new Error('Pick a time in the next year')
}

/** The post a note is, if it is one: its reminder is the note's. */
const postIdOf = (noteId: string) =>
  stmt('SELECT id FROM messages WHERE note_id = ? AND thread_id IS NULL AND hidden_at IS NULL', true).get(noteId) as number | undefined

/** Sets a note's reminder (replacing one it had), or clears it (dueAt null). */
export function setNoteReminder(noteId: string, dueAt: number | null) {
  const post = postIdOf(noteId)
  if (post !== undefined) return void setReminder(post, dueAt)
  if (dueAt === null) stmt('DELETE FROM note_reminders WHERE note_id = ?').run(noteId)
  else {
    checkDue(dueAt)
    if (!fs.existsSync(fileOf(noteId))) throw new Error('No such note')
    stmt(
      `INSERT INTO note_reminders (note_id, due_at) VALUES (?, ?)
       ON CONFLICT(note_id) DO UPDATE SET due_at = excluded.due_at, fired_at = NULL`,
    ).run(noteId, dueAt)
  }
  notify('notes')
  if (dueAt !== null && dueAt <= Date.now()) void fireDue()
}

/** Every note's reminder, by note (a post's too): what the notes' menus and page show. */
export function noteReminders(): Record<string, number> {
  const rows = stmt(
    `SELECT note_id, due_at FROM note_reminders
     UNION ALL SELECT m.note_id, rm.due_at FROM reminders rm JOIN messages m ON m.id = rm.message_id
       WHERE m.note_id IS NOT NULL AND m.thread_id IS NULL AND m.hidden_at IS NULL`,
  ).all() as { note_id: string; due_at: number }[]
  return Object.fromEntries(rows.map((r) => [r.note_id, r.due_at]))
}

/** The note opened: its reminder, if due, is done. */
export function clearDueNoteReminder(noteId: string) {
  if (stmt('DELETE FROM note_reminders WHERE note_id = ? AND due_at <= ?').run(noteId, Date.now()).changes) notify('notes')
}

/** Sets a post's reminder (replacing one it had), or clears it (dueAt null). */
export function setReminder(messageId: number, dueAt: number | null) {
  const m = stmt('SELECT id, channel_id, thread_id FROM messages WHERE id = ? AND hidden_at IS NULL').get(messageId) as
    | { id: number; channel_id: string; thread_id: number | null }
    | undefined
  if (!m) throw new Error('No such message')
  if (m.thread_id !== null) throw new Error('Only a post can have a reminder, not a reply')
  if (dueAt === null) {
    stmt('DELETE FROM reminders WHERE message_id = ?').run(messageId)
  } else {
    checkDue(dueAt)
    stmt(
      `INSERT INTO reminders (message_id, due_at, created_at) VALUES (?, ?, ?)
       ON CONFLICT(message_id) DO UPDATE SET due_at = excluded.due_at, fired_at = NULL, created_at = excluded.created_at`,
    ).run(messageId, dueAt, Date.now())
  }
  notify(m.channel_id)
  // One due now (or already past): fire it at once rather than at the next check.
  if (dueAt !== null && dueAt <= Date.now()) void fireDue()
  return { channelId: m.channel_id }
}

/** SQL: reminder `rm` of a visible post is due (to count it as unread). */
export const DUE_REMINDER = `rm.due_at <= CAST(unixepoch('subsec') * 1000 AS INTEGER)
  AND EXISTS (SELECT 1 FROM messages p WHERE p.id = rm.message_id AND p.hidden_at IS NULL)`

/** Every reminder (pending or due), by post: what the pages show. */
export function allReminders() {
  return new Map(
    (stmt('SELECT message_id, due_at FROM reminders').all() as { message_id: number; due_at: number }[]).map((r) => [
      r.message_id,
      r.due_at,
    ]),
  )
}

/** Due reminders in a channel (their posts' ids). */
export const dueReminders = (channelId: string) =>
  stmt(
    `SELECT rm.message_id FROM reminders rm JOIN messages m ON m.id = rm.message_id
     WHERE m.channel_id = ? AND ${DUE_REMINDER} ORDER BY rm.due_at`,
    true,
  ).all(channelId) as number[]

/** A post's id now (a new version replaced the one a page showed: message_moves). */
const currentId = (id: number) => (stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(id) as number | undefined) ?? id
const dueAt = (id: number) => (stmt('SELECT due_at FROM reminders WHERE message_id = ?', true).get(id) as number | undefined) ?? 0

/**
 * Seen: a channel's due reminders (or all channels') are done, and so their notifications read.
 * Pending ones stay; so do those due after `before` (a Mark read sent late: they came since), and,
 * given `only` (the posts a page showed), those it didn't show.
 */
export function clearDueReminders(channelId?: string, before?: number, only?: number[]) {
  const shown = only && new Set(only.map(currentId))
  const ids = (
    channelId
      ? dueReminders(channelId)
      : (stmt(`SELECT rm.message_id FROM reminders rm WHERE ${DUE_REMINDER}`, true).all() as number[])
  ).filter((id) => (before === undefined || dueAt(id) <= before) && (!shown || shown.has(id)))
  const del = stmt('DELETE FROM reminders WHERE message_id = ?')
  for (const id of ids) del.run(id)
  readNotificationsAbout(ids.map(postTarget))
  return ids.length
}

/**
 * Due reminders not yet announced: each gets its push once, and open pages refresh (the post
 * counts as unread now). Never throws.
 */
export async function fireDue() {
  try {
    // Claimed in one statement before any push: two checks running at once (setReminder's and the
    // timer's) never both get the same reminder, so it never buzzes twice.
    const ids = stmt(
        `UPDATE reminders SET fired_at = ? WHERE fired_at IS NULL
           AND message_id IN (SELECT rm.message_id FROM reminders rm WHERE ${DUE_REMINDER})
         RETURNING message_id`,
        true,
      )
      .all(Date.now()) as number[]
    for (const id of ids) {
      const channel = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(id) as string | undefined
      if (channel) notify(channel)
      await pushReminder(id)
    }
    const notes = stmt('SELECT note_id FROM note_reminders WHERE fired_at IS NULL AND due_at <= ?', true).all(Date.now()) as string[]
    for (const id of notes) {
      // A deleted note's waits, in case it's restored.
      if (!fs.existsSync(fileOf(id))) continue
      if (!stmt('UPDATE note_reminders SET fired_at = ? WHERE note_id = ? AND fired_at IS NULL').run(Date.now(), id).changes) continue
      notify('notes')
      await pushNoteReminder(id)
    }
  } catch (e) {
    console.error('reminders:', e)
  }
}

/**
 * Look for due reminders, timed to-dos about to start (todo-alerts.server.ts) and a new version of
 * Nocha (update.server.ts, a few times a day), every CHECK_MS
 * in the background (started with the server: plugins/background.ts).
 */
export function startReminders() {
  const g = globalThis as unknown as { __nochaReminderTimer?: NodeJS.Timeout }
  // unref: a timer mustn't keep the process alive when the server stops.
  g.__nochaReminderTimer ??= setInterval(() => {
    void fireDue()
    void fireTodoAlerts()
    void fireSavedReminders()
    void watchUpdates()
    tidyIdle()
  }, CHECK_MS).unref()
}

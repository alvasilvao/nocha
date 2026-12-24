// Server function for the Calendar page (server/calendar.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { calendarItems, retime } from '#/server/calendar.server'
import { listCalendars } from '#/server/outside-calendars.server'
import { stmt } from '#/server/db.server'
import { renderMarkdown } from '#/server/markdown.server'
import { loadsWeb } from '#/server/message-view.server'
import { addTodo, removeTodo, rewriteTodo } from '#/server/todos.server'
import { formatTodo, parseTodo } from '#/lib/todo-fields'

export type { CalItem, CalKind } from '#/server/calendar.server'

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** What Nocha knows for the days from `from` to `to` (both included, at most ~4 months). */
export const getCalendar = createServerFn({ method: 'GET' })
  .validator((d: { from: string; to: string }) => {
    if (!DAY.test(String(d.from)) || !DAY.test(String(d.to))) throw new Error('Days are YYYY-MM-DD')
    const span = (Date.parse(d.to) - Date.parse(d.from)) / 86_400_000
    // A month and the months either side of it (a swipe shows them): at most ~16 weeks.
    if (!(span >= 0 && span <= 120)) throw new Error('At most four months at a time')
    return { from: String(d.from), to: String(d.to) }
  })
  .handler(async ({ data }) => ({
    items: await calendarItems(data.from, data.to),
    calendars: listCalendars().map(({ id, name, color }) => ({ id, name, color })),
    now: Date.now(),
  }))

/** Minutes from midnight, a whole number in the day (end may be 24:00). */
const minutes = (v: unknown, max: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

/**
 * A to-do for a day, from the calendar: `- [ ] text 📅 day 14:00-15:00` (no times for an all-day
 * one) at the end of its day's note (today's for today or before), as the To-do page's box adds them, so it shows on that day
 * here and on /todo. A date typed in the text wins. Returns where it went (Undo: undoCapture in
 * functions/voice).
 */
export const addTodoOn = createServerFn({ method: 'POST' })
  .validator((d: { text: string; day: string; start?: number | null; end?: number | null }) => {
    const text = String(d.text).replace(/\s+/g, ' ').trim().slice(0, 2000)
    if (!text) throw new Error('Nothing to add')
    if (!DAY.test(String(d.day))) throw new Error('Days are YYYY-MM-DD')
    const start = d.start == null ? null : minutes(d.start, 24 * 60 - 1)
    const end = d.end == null ? null : minutes(d.end, 24 * 60)
    if ((d.start != null && start === null) || (d.end != null && end === null)) throw new Error('Times are minutes in the day')
    if (start !== null && end !== null && end <= start) throw new Error('It ends before it starts')
    return { text, day: String(d.day), start, end: start === null ? null : end }
  })
  .handler(async ({ data }) => {
    const typed = parseTodo(data.text)
    return addTodo(typed.day ? formatTodo(typed) : formatTodo({ ...typed, day: data.day, start: data.start, end: data.end }))
  })

/**
 * Moves a to-do to another day and time (dragged on the calendar): its 📅 date and time change in
 * its note, nothing else. `raw` is the line as the page saw it. Returns the line
 * as written (Undo moves it back with that).
 */
export const moveTodo = createServerFn({ method: 'POST' })
  .validator((d: { noteId: string; line: number; raw: string; day: string; start: number | null; end: number | null }) => {
    if (!DAY.test(String(d.day))) throw new Error('Days are YYYY-MM-DD')
    const start = d.start == null ? null : minutes(d.start, 24 * 60 - 1)
    const end = d.end == null ? null : minutes(d.end, 24 * 60)
    if ((d.start != null && start === null) || (d.end != null && end === null)) throw new Error('Times are minutes in the day')
    if (start !== null && end !== null && end <= start) throw new Error('It ends before it starts')
    return { noteId: String(d.noteId), line: Number(d.line), raw: String(d.raw), day: String(d.day), start, end: start === null ? null : end }
  })
  .handler(async ({ data }) => rewriteTodo(data.noteId, data.line, data.raw, (text) => retime(text, data.day, data.start, data.end)))

/** Takes a to-do's line out of its note, if it's still as the page saw it. */
export const deleteTodo = createServerFn({ method: 'POST' })
  .validator((d: { noteId: string; line: number; raw: string }) => ({ noteId: String(d.noteId), line: Number(d.line), raw: String(d.raw) }))
  .handler(async ({ data }) => {
    removeTodo(data.noteId, data.line, data.raw)
    return { ok: true }
  })

/** A post (or a reminder's post) for the calendar's detail view. */
export const getCalendarPost = createServerFn({ method: 'GET' })
  .validator((id: number) => Number(id))
  .handler(async ({ data }) => {
    const row = stmt(
      `SELECT m.id, m.body, m.created_at, m.author, m.note_id, m.meta, c.name, c.icon, rm.due_at FROM messages m
       JOIN channels c ON c.id = m.channel_id LEFT JOIN reminders rm ON rm.message_id = m.id
       WHERE m.id = ? AND m.hidden_at IS NULL`,
    ).get(data) as { id: number; body: string; created_at: number; author: string; note_id: string | null; meta: string | null; name: string; icon: string | null; due_at: number | null } | undefined
    if (!row) return null
    const replies = stmt('SELECT COUNT(*) FROM messages WHERE thread_id = ? AND hidden_at IS NULL', true).get(row.id) as number
    return {
      id: row.id,
      html: row.body ? renderMarkdown(row.body, { pictures: loadsWeb(row) }) : '',
      channel: row.name,
      icon: row.icon,
      createdAt: row.created_at,
      reminderAt: row.due_at,
      replies,
    }
  })
